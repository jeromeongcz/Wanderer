import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { FormEvent } from 'react';
import { request } from './api.ts';
import { Progress, JobProgress } from './progress.tsx';
import { configDefault, factualKinds, genres, looks, languages } from '../shared/creative.ts';
import type { Creative, CreativeConfig, Draft, Provider, Routes, Shot, Source } from '../shared/creative.ts';
import type { Job, Project } from '../shared/model.ts';

type Tab='research'|'script'|'scenes'|'review';
const tabs:[Tab,string][]=[['research','Research & Ideas'],['script','Script Writing'],['scenes','Scene Planning'],['review','Review & Approval']];
const empty:Creative={config:configDefault,draft:null,approved:null,version:0};
const newSource=():Source=>({id:'S'+crypto.randomUUID().slice(0,8),title:'',url:'',excerpt:'',verified:false});
const select=(values:readonly string[])=>values.map(x=><option key={x}>{x}</option>);
function starter(p:Project,c:CreativeConfig):Draft{
  return {title:p.title,logline:'',storyArc:'',characters:[],environments:[{name:'Setting',description:''}],
    scenes:[{title:'Opening',seconds:c.duration,beat:'',narration:'',dialogue:[],characters:[],environment:'Setting',
      shot:'',art:'',motion:'',transition:'Cut',audio:'',sourceIds:[]}]};
}

export function CreativePlanner({project,document,routes,limits,active,online,dirtyNotes,refresh,openAI,notes}:{
  project:Project;document:Creative|undefined;routes:Routes;limits:Provider[];active:Job|undefined;
  online:boolean;dirtyNotes:boolean;refresh:()=>void;openAI:()=>void;notes?:ReactNode;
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
  const [tab,setTab]=useState<Tab>('research');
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
  function shotPatch(value:Partial<Shot>,at=selected){
    if(draft&&draft.scenes[at])setDraft({...draft,scenes:draft.scenes.map((s,i)=>i===at?{...s,...value}:s)});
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
  const saveDraft=<button disabled={configDirty||!draftDirty} onClick={()=>{
    let result:Draft|string=draft as Draft;
    if(editJson!==null){try{result=JSON.parse(editJson);}catch{setError('Fix the draft JSON before saving.');return;}}
    void send('draft','Validating and saving draft',{version:seenVersion,draft:result});
  }}>Save draft</button>;
  const needDraft=<p className="muted">No plan yet. Generate one in Script Writing or start a manual draft there.</p>;
  const total=draft?.scenes.reduce((n,s)=>n+s.seconds,0)??0;
  return <section className="panel form creative-planner" aria-label="Creative plan">
    <div className="line"><div><h2>Creative plan</h2><p>Research, write, plan and approve your video in one place.</p></div>
      {locked&&<span className="tag completed">Approved</span>}</div>
    <div className="segments studio-tabs" role="tablist" aria-label="Creative Studio sections">{tabs.map(([id,label])=>
      <button key={id} role="tab" aria-selected={tab===id} aria-pressed={tab===id} onClick={()=>setTab(id)}>{label}</button>)}</div>
    {active&&<JobProgress job={active}/>}
    {busy&&<Progress label={busy}/>}
    {feedback&&<p role="status">{feedback}</p>}
    {error&&<p className="error" role="alert">{error}</p>}
    {stale&&(configDirty||draftDirty)&&<div className="message"><span>The saved draft changed. Reload it before editing.</span>
      <button onClick={()=>reset(persisted)}>Load saved version</button></div>}
    <form className="form" hidden={tab!=='research'} onSubmit={e=>{e.preventDefault();void send('config','Saving creative brief',{version:seenVersion,config});}}>
      <fieldset className="creative-fields" disabled={disabled||locked||stale}>
        <legend>Concept and production brief</legend>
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
      {notes}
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
    <div hidden={tab!=='script'} className="form">
      <div className="provider-card">
        <div className="line"><div><strong>Unified creative plan</strong><small>{showRoute(route)}</small></div><button onClick={openAI}>AI settings</button></div>
        <p>One explicit request sends the saved brief to this provider and returns the script, storyboard and scene specifications together. Matching drafts are reused locally. OpenRouter enforces the output limit; local CLI providers report usage only when available.</p>
        {dirtyNotes&&<small>Save your story notes first (Research &amp; Ideas).</small>}
        {configDirty&&<small>Save your brief first (Research &amp; Ideas).</small>}
        {routeLimited&&<small>Provider paused after a usage limit. Review it in AI settings before trying again.</small>}
        <div className="inline">
          <button className="primary" disabled={genDisabled||!route||!!routeLimited} onClick={()=>void send('generate','Starting creative job',{version:seenVersion},false)}>Generate plan</button>
          {!draft&&!locked&&<button disabled={disabled||stale||configDirty} onClick={()=>setDraft(starter(project,config))}>Start manual draft</button>}
        </div>
      </div>
      {!draft?needDraft:<fieldset className="form ai-fields" disabled={disabled||locked||stale}>
        <div className="line"><h3>Script</h3><small>{draft.scenes.length} scene(s) · {total}s · {config.language}</small></div>
        <label>Plan title<input value={draft.title} maxLength={100} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
        <label>Logline (hook)<textarea value={draft.logline} maxLength={500} rows={2} onChange={e=>setDraft({...draft,logline:e.target.value})}/></label>
        <label>Story arc (conflict, progression, climax, ending)<textarea value={draft.storyArc} maxLength={1300} rows={3} onChange={e=>setDraft({...draft,storyArc:e.target.value})}/></label>
        {draft.scenes.map((s,i)=><div className="script-row" key={i}>
          <strong>{i+1}. {s.title}</strong>
          <label>Story beat<textarea rows={2} value={s.beat} onChange={e=>shotPatch({beat:e.target.value},i)}/></label>
          <label>Narration<textarea rows={3} value={s.narration} onChange={e=>shotPatch({narration:e.target.value},i)}/></label>
        </div>)}
        {saveDraft}
      </fieldset>}
    </div>
    <div hidden={tab!=='scenes'} className="form">
      {!draft?needDraft:<>
        <fieldset className="form ai-fields" disabled={disabled||locked||stale}>
          <div className="line"><h3>Selected scene</h3><select aria-label="Storyboard scene" value={selected} onChange={e=>{setSelected(Number(e.target.value));setChange('');}}>
            {draft.scenes.map((s,i)=><option key={i} value={i}>{i+1}. {s.title}</option>)}
          </select></div>
          {shot&&<div className="creative-fields">{([
            ['title','Scene title'],['shot','Camera and shot'],['art','Art direction and visual style'],['motion','Animation and motion'],
            ['transition','Transition'],['audio','Audio direction'],
          ] as const).map(([key,label])=><label key={key}>{label}<textarea rows={2} value={shot[key]} onChange={e=>shotPatch({[key]:e.target.value})}/></label>)}
            <label>Scene seconds<input type="number" min={1} max={600} value={shot.seconds||''} onChange={e=>shotPatch({seconds:Number(e.target.value)})}/></label>
            <label>Environment<select value={shot.environment} onChange={e=>shotPatch({environment:e.target.value})}>
              {select(draft.environments.map(x=>x.name))}</select></label>
            {fact&&<div>{config.sources.filter(s=>s.verified).map(s=><label className="checkline" key={s.id}>
              <input type="checkbox" checked={shot.sourceIds.includes(s.id)} onChange={e=>shotPatch({sourceIds:e.target.checked?[...shot.sourceIds,s.id]:shot.sourceIds.filter(x=>x!==s.id)})}/> {s.id} · {s.title}
            </label>)}</div>}
          </div>}
          <details><summary>Characters, environments, dialogue and scene list (advanced)</summary>
            <p className="muted">Edit the structured draft to change casts, environments, dialogue lines or add/reorder scenes. Reuse the same character and environment names across scenes to keep continuity. The server checks references and timing before saving.</p>
            {editJson===null?<button onClick={()=>setEditJson(JSON.stringify(draft,null,2))}>Edit structured draft</button>:
              <label>Structured draft JSON<textarea className="plan-json" rows={12} value={editJson} onChange={e=>setEditJson(e.target.value)}/></label>}
          </details>
          {saveDraft}
        </fieldset>
        {shot&&!locked&&<details><summary>Refine just this scene</summary>
          <p>{showRoute(refinement)}. Other scenes and your existing media will be kept.</p>
          <form className="form" onSubmit={(e:FormEvent)=>{e.preventDefault();void send('generate','Starting scene refinement',{version:seenVersion,scene:selected,change},false);}}>
            <label>Scene change<textarea value={change} maxLength={500} rows={2} onChange={e=>setChange(e.target.value)}/></label>
            <button disabled={genDisabled||!persisted.draft||!refinement||!!refineLimited||!change.trim()}>Refine selected scene</button>
          </form>
        </details>}
      </>}
    </div>
    <div hidden={tab!=='review'} className="form">
      {!draft?needDraft:<>
        <div className="review-plan">
          <h3>{draft.title}</h3>
          {draft.logline&&<p>{draft.logline}</p>}
          {draft.storyArc&&<p className="muted">{draft.storyArc}</p>}
          <p className="muted"><strong>Characters:</strong> {draft.characters.map(c=>c.name).join(', ')||'none'} · <strong>Environments:</strong> {draft.environments.map(c=>c.name).join(', ')||'none'} · {draft.scenes.length} scene(s), {total}s</p>
          <ol className="review-scenes">{draft.scenes.map((s,i)=><li key={i}>
            <div className="line"><strong>{i+1}. {s.title}</strong><small>{s.seconds}s · {s.environment}</small></div>
            {s.narration&&<p>{s.narration}</p>}
            <small className="muted">{[s.shot,s.art,s.motion,s.audio].filter(Boolean).join(' · ')}</small>
            {!locked&&<div className="inline"><button type="button" onClick={()=>setTab('script')}>Edit script</button>
              <button type="button" onClick={()=>{setSelected(i);setTab('scenes');}}>Plan scene</button></div>}
          </li>)}</ol>
        </div>
        {fact&&!locked&&<label className="checkline"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I checked these factual claims against the cited sources.</label>}
        {locked?<button disabled={disabled||stale} onClick={()=>void send('unlock','Unlocking draft',{version:seenVersion})}>Unlock draft for editing</button>:
          <button className="primary" disabled={disabled||stale||configDirty||draftDirty||!persisted.draft||(fact&&!confirmed)}
            onClick={()=>void send('approve','Approving plan',{version:seenVersion,confirmSources:confirmed})}>Approve plan</button>}
        {!locked&&<small>Approving saves the plan and unlocks Visuals &amp; Animation scenes. Edits after approval need an explicit unlock. Regenerate a single scene from Scene Planning to avoid resending the whole plan.</small>}
      </>}
    </div>
  </section>;
}
