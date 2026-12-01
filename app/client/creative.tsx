import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { request } from './api.ts';
import { Progress, JobProgress } from './progress.tsx';
import { configDefault, factualKinds, genres, looks, languages } from '../shared/creative.ts';
import type { Creative, CreativeConfig, Draft, Provider, Routes, Shot, Source } from '../shared/creative.ts';
import type { Job, Project } from '../shared/model.ts';

const empty:Creative={config:configDefault,draft:null,approved:null,version:0};
const newSource=():Source=>({id:'S'+crypto.randomUUID().slice(0,8),title:'',url:'',excerpt:'',verified:false});
const select=(values:readonly string[])=>values.map(x=><option key={x}>{x}</option>);
function starter(p:Project,c:CreativeConfig):Draft{
  return {title:p.title,logline:'',storyArc:'',characters:[],environments:[{name:'Setting',description:''}],
    scenes:[{title:'Opening',seconds:c.duration,beat:'',narration:'',dialogue:[],characters:[],environment:'Setting',
      shot:'',art:'',motion:'',transition:'Cut',audio:'',sourceIds:[]}]};
}

export function CreativePlanner({project,document,routes,limits,active,online,dirtyNotes,refresh,openAI}:{
  project:Project;document:Creative|undefined;routes:Routes;limits:Provider[];active:Job|undefined;
  online:boolean;dirtyNotes:boolean;refresh:()=>void;openAI:()=>void;
}){
  const persisted=document??empty;
  const [config,setConfig]=useState<CreativeConfig>(persisted.config);
  const [draft,setDraft]=useState<Draft|null>(persisted.draft);
  const [seenVersion,setSeenVersion]=useState(persisted.version);
  const [baseline,setBaseline]=useState(persisted);
  const [busy,setBusy]=useState('');
  const [error,setError]=useState('');
  const [feedback,setFeedback]=useState('');
  const [selected,setSelected]=useState(0);
  const [editJson,setEditJson]=useState<string|null>(null);
  const [change,setChange]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const stale=seenVersion<persisted.version;
  const disabled=!online||!!busy||!!active;
  const locked=!!persisted.approved;
  const configDirty=JSON.stringify(config)!==JSON.stringify(baseline.config);
  const draftDirty=JSON.stringify(draft)!==JSON.stringify(baseline.draft)||editJson!==null;
  const fact=factualKinds.has(project.kind);
  const route=routes.overrides.plan??routes.default;
  const refinement=routes.overrides.scene??routes.default;
  const shot=draft?.scenes[selected];
  const showRoute=(r:typeof route)=>r?`${r.provider} · ${r.model} · ${r.reasoning==='default'?'provider default':r.reasoning}`:'No route configured';
  const patch=(key:string,value:unknown)=>setConfig(prev=>({...prev,[key]:value}));
  function sources(index:number,values:Partial<Source>){
    setConfig(prev=>({...prev,sources:prev.sources.map((s,i)=>i===index?{...s,...values}:s)}));
    setConfirmed(false);
  }
  function reset(data:Creative){
    setBaseline(data);setConfig(data.config);setDraft(data.draft);setSeenVersion(data.version);setEditJson(null);setConfirmed(false);
    setSelected(i=>Math.min(i,Math.max(0,(data.draft?.scenes.length??1)-1)));
  }
  useEffect(()=>{
    if(stale&&!configDirty&&!draftDirty)reset(persisted);
  },[persisted,stale,configDirty,draftDirty]);
  function shotPatch(value:Partial<Shot>){
    if(draft&&shot)setDraft({...draft,scenes:draft.scenes.map((s,i)=>i===selected?{...s,...value}:s)});
  }
  async function send(action:string,label:string,body:unknown,updates=true){
    setBusy(label);setError('');setFeedback('');
    try {
      const response=await request<Creative & {cached?:boolean}>(`/projects/${project.id}/creative/${action}`,body);
      if(updates)reset(response);
      setFeedback(response.cached?'Reused a matching validated draft. No provider request.':
        action==='generate'?'Creative job started. See progress and Jobs.':action==='approve'?'Plan approved. Scenes are available in Visuals & Animation.':'Saved.');
    }catch(e){setError(e instanceof Error?e.message:'Creative Studio action failed.');}
    finally{setBusy('');refresh();}
  }
  const genDisabled=disabled||locked||configDirty||draftDirty||stale||dirtyNotes||persisted.config.mode==='Manual';
  const routeLimited=route&&limits.includes(route.provider);
  const refineLimited=refinement&&limits.includes(refinement.provider);
  return <section className="panel form creative-planner" aria-label="Creative plan">
    <div className="line"><div><h2>Creative plan</h2><p>Plan your script, storyboard, characters, settings, and shot direction together.</p></div>
      {locked&&<span className="tag completed">Approved</span>}</div>
    {active&&<JobProgress job={active}/>}
    {busy&&<Progress label={busy}/>}
    {feedback&&<p role="status">{feedback}</p>}
    {error&&<p className="error" role="alert">{error}</p>}
    {stale&&(configDirty||draftDirty)&&<div className="message"><span>The saved draft changed. Reload it before editing.</span>
      <button onClick={()=>reset(persisted)}>Load saved version</button></div>}
    <form className="form" onSubmit={e=>{e.preventDefault();void send('config','Saving creative brief',{version:seenVersion,config});}}>
      <fieldset className="creative-fields" disabled={disabled||locked||stale}>
        <legend>Production brief</legend>
        <label>Primary genre<select value={config.genre[0]??'AI decides'} onChange={e=>patch('genre',[e.target.value,...config.genre.slice(1)].filter((v,i,a)=>a.indexOf(v)===i))}>{select(genres)}</select></label>
        <label>Second genre (optional)<select value={config.genre[1]??''} onChange={e=>patch('genre',e.target.value?[config.genre[0]??'AI decides',e.target.value]:[config.genre[0]??'AI decides'])}>
          <option value="">None</option>{select(genres.filter(g=>g!==(config.genre[0]??'AI decides')&&g!=='AI decides'))}</select></label>
        <label>Visual style<select value={config.style} onChange={e=>patch('style',e.target.value)}>{select(looks)}</select></label>
        <label>Length (seconds)<input type="number" value={config.duration||''} min={3} max={600} onChange={e=>patch('duration',Number(e.target.value))} required/></label>
        <label>Language<select value={config.language} onChange={e=>patch('language',e.target.value)}>{select(languages)}</select></label>
        <label>Quality<select value={config.quality} onChange={e=>patch('quality',e.target.value)}>{select(['Draft','Cinematic','Premium'])}</select></label>
        <label>Workflow mode<select value={config.mode} onChange={e=>patch('mode',e.target.value)}>{select(['Automatic','Guided','Manual'])}</select></label>
        <label>OpenRouter output token limit<input type="number" min={700} max={8000} value={config.outputBudget||''} required onChange={e=>patch('outputBudget',Number(e.target.value))}/></label>
        <label className="checkline"><input type="checkbox" checked={config.dialogue} onChange={e=>patch('dialogue',e.target.checked)}/> Include dialogue</label>
        <label className="checkline"><input type="checkbox" checked={config.captions} onChange={e=>patch('captions',e.target.checked)}/> Plan captions</label>
      </fieldset>
      <details open={fact||undefined}><summary>Research sources {fact?'(required for factual videos)':'(optional)'}</summary>
        <p className="muted">Add evidence you’ve opened and checked. Only reviewed excerpts are sent to the selected provider. Wanderer doesn’t fetch or verify sources automatically.</p>
        {config.sources.map((s,i)=><fieldset className="form source-row" key={i} disabled={disabled||locked||stale}>
          <legend>Source {i+1}</legend>
          <label>Source title<input required maxLength={120} value={s.title} onChange={e=>sources(i,{title:e.target.value,verified:false})}/></label>
          <label>HTTPS source URL<input required type="url" maxLength={500} value={s.url} onChange={e=>sources(i,{url:e.target.value,verified:false})}/></label>
          <label>Relevant excerpt<textarea required maxLength={900} rows={2} value={s.excerpt} onChange={e=>sources(i,{excerpt:e.target.value,verified:false})}/></label>
          <label className="checkline"><input type="checkbox" checked={s.verified} onChange={e=>sources(i,{verified:e.target.checked})}/> I checked this source</label>
          <button type="button" onClick={()=>patch('sources',config.sources.filter((_,k)=>k!==i))}>Remove source</button>
        </fieldset>)}
        {!!persisted.config.sources.length&&<ul>{persisted.config.sources.map(s=><li key={s.id}>
          <a href={s.url} target="_blank" rel="noreferrer noopener">{s.title}</a> · {s.id} · {s.verified?'reviewed':'not reviewed'}
        </li>)}</ul>}
        {!locked&&<button type="button" disabled={disabled||stale||config.sources.length>=8}
          onClick={()=>patch('sources',[...config.sources,newSource()])}>Add source</button>}
      </details>
      {!locked&&<button disabled={disabled||stale||!configDirty}>Save brief</button>}
    </form>
    <div className="provider-card">
      <div className="line"><div><strong>Unified creative plan</strong><small>{showRoute(route)}</small></div><button onClick={openAI}>AI settings</button></div>
      <p>One explicit request sends the saved brief to this provider. Matching drafts are reused locally. OpenRouter enforces the output limit; local CLI providers report usage only when available.</p>
      {dirtyNotes&&<small>Save your story notes first.</small>}
      {configDirty&&<small>Save your brief first.</small>}
      {routeLimited&&<small>Provider paused after a usage limit. Review it in AI settings before trying again.</small>}
      <div className="inline">
        <button className="primary" disabled={genDisabled||!route||!!routeLimited} onClick={()=>void send('generate','Starting creative job',{version:seenVersion},false)}>Generate plan</button>
        {!draft&&!locked&&<button disabled={disabled||stale||configDirty} onClick={()=>setDraft(starter(project,config))}>Start manual draft</button>}
      </div>
    </div>
    {draft&&<section className="form">
      <div className="line"><h3>Script and storyboard</h3><small>{draft.scenes.length} scene(s) · {draft.scenes.reduce((n,s)=>n+s.seconds,0)}s</small></div>
      <fieldset className="form ai-fields" disabled={disabled||locked||stale}>
        <label>Plan title<input value={draft.title} maxLength={100} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
        <label>Logline<textarea value={draft.logline} maxLength={500} rows={2} onChange={e=>setDraft({...draft,logline:e.target.value})}/></label>
        <label>Story arc<textarea value={draft.storyArc} maxLength={1300} rows={3} onChange={e=>setDraft({...draft,storyArc:e.target.value})}/></label>
        <div className="line"><h3>Selected scene</h3><select aria-label="Storyboard scene" value={selected} onChange={e=>{setSelected(Number(e.target.value));setChange('');}}>
          {draft.scenes.map((s,i)=><option key={i} value={i}>{i+1}. {s.title}</option>)}
        </select></div>
        {shot&&<div className="creative-fields">{([
          ['title','Scene title'],['beat','Story beat'],['narration','Narration'],['shot','Camera and shot'],
          ['art','Art direction'],['motion','Motion'],['transition','Transition'],['audio','Audio'],
        ] as const).map(([key,label])=><label key={key}>{label}<textarea rows={key==='narration'?3:2} value={shot[key]} onChange={e=>shotPatch({[key]:e.target.value})}/></label>)}
          <label>Scene seconds<input type="number" min={1} max={600} value={shot.seconds||''} onChange={e=>shotPatch({seconds:Number(e.target.value)})}/></label>
          <label>Environment<select value={shot.environment} onChange={e=>shotPatch({environment:e.target.value})}>
            {select(draft.environments.map(x=>x.name))}</select></label>
          {fact&&<div>{config.sources.filter(s=>s.verified).map(s=><label className="checkline" key={s.id}>
            <input type="checkbox" checked={shot.sourceIds.includes(s.id)} onChange={e=>shotPatch({sourceIds:e.target.checked?[...shot.sourceIds,s.id]:shot.sourceIds.filter(x=>x!==s.id)})}/> {s.id} · {s.title}
          </label>)}</div>}
        </div>}
        <details><summary>Characters, environments, dialogue, and scene list (advanced)</summary>
          <p className="muted">Edit the structured draft to change casts, dialogue lines, or add/reorder scenes. The server checks references and timing before saving.</p>
          {editJson===null?<button onClick={()=>setEditJson(JSON.stringify(draft,null,2))}>Edit structured draft</button>:
            <label>Structured draft JSON<textarea className="plan-json" rows={12} value={editJson} onChange={e=>setEditJson(e.target.value)}/></label>}
        </details>
        <button disabled={configDirty||!draftDirty} onClick={()=>{
          let result:Draft|string=draft;
          if(editJson!==null){try{result=JSON.parse(editJson);}catch{setError('Fix the draft JSON before saving.');return;}}
          void send('draft','Validating and saving draft',{version:seenVersion,draft:result});
        }}>Save draft</button>
      </fieldset>
      {shot&&!locked&&<details><summary>Refine just this scene</summary>
        <p>{showRoute(refinement)}. Other scenes and your existing media will be kept.</p>
        <form className="form" onSubmit={(e:FormEvent)=>{e.preventDefault();void send('generate','Starting scene refinement',{version:seenVersion,scene:selected,change},false);}}>
          <label>Scene change<textarea value={change} maxLength={500} rows={2} onChange={e=>setChange(e.target.value)}/></label>
          <button disabled={genDisabled||!persisted.draft||!refinement||!!refineLimited||!change.trim()}>Refine selected scene</button>
        </form>
      </details>}
      {fact&&!locked&&<label className="checkline"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I checked these factual claims against the cited sources.</label>}
      {locked?<button disabled={disabled||stale} onClick={()=>void send('unlock','Unlocking draft',{version:seenVersion})}>Unlock draft for editing</button>:
        <button className="primary" disabled={disabled||stale||configDirty||draftDirty||!persisted.draft||(fact&&!confirmed)}
          onClick={()=>void send('approve','Approving storyboard',{version:seenVersion,confirmSources:confirmed})}>Approve plan</button>}
    </section>}
  </section>;
}
