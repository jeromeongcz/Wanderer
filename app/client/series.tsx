import { useState } from 'react';
import { Plus, BookOpen, Check, ArrowRight } from 'lucide-react';
import { request } from './api.ts';
import { Progress } from './progress.tsx';
import type { Bible, Conflict, Episode, Fact, Series, SeriesCharacter } from '../shared/series.ts';
import type { LibraryEntry, Project } from '../shared/model.ts';

const blankCharacter:SeriesCharacter={name:'',appearance:'',voice:'',powers:'',limits:'',relationships:''};
function Facts({facts,change,disabled=false}:{facts:Fact[];change:(facts:Fact[])=>void;disabled?:boolean}){
  return <div className="form">
    {facts.map((f,i)=><div className="form source-row" key={i}>
      <label>Canon fact name<input value={f.key} maxLength={120} disabled={disabled}
        onChange={e=>change(facts.map((r,j)=>j===i?{...r,key:e.target.value}:r))}/></label>
      <label>Canon fact value<textarea rows={2} value={f.value} maxLength={550} disabled={disabled}
        onChange={e=>change(facts.map((r,j)=>j===i?{...r,value:e.target.value}:r))}/></label>
      {!disabled&&<button type="button" onClick={()=>change(facts.filter((_,j)=>j!==i))}>Remove fact</button>}
    </div>)}
    {!disabled&&<button type="button" disabled={facts.length>=24} onClick={()=>change([...facts,{key:'',value:''}])}>Add canon fact</button>}
  </div>;
}

function BibleEditor({item,library,refresh}:{item:Series;library:LibraryEntry[];refresh:()=>void}){
  const [title,setTitle]=useState(item.title),[b,setBible]=useState(item.bible),[version,setVersion]=useState(item.version);
  const [busy,setBusy]=useState(false),[status,setStatus]=useState(''),[error,setError]=useState('');
  const change=<K extends keyof Bible>(key:K,value:Bible[K])=>setBible(prev=>({...prev,[key]:value}));
  const character=(i:number,key:keyof SeriesCharacter,value:string)=>change('characters',b.characters.map((c,j)=>j===i?{...c,[key]:value}:c));
  return <form className="panel artwork-panel" aria-label="Series Bible" onSubmit={async e=>{
    e.preventDefault();setBusy(true);setError('');setStatus('');
    try{
      const saved=await request<Series>('/series/'+item.id+'/save',{title,bible:b,version});
      setVersion(saved.version);setTitle(saved.title);setBible(saved.bible);setStatus('Series Bible saved.');refresh();
    }catch(e){setError(e instanceof Error?e.message:'Bible could not be saved.');}
    finally{setBusy(false);}
  }}>
    <div className="line"><h2><BookOpen size={17}/> Series Bible</h2><small>Local continuity · revision {version}</small></div>
    {busy&&<Progress label="Saving Series Bible"/>}
    {error&&<p className="error" role="alert">{error}</p>}
    {status&&<p role="status">{status}</p>}
    {item.version>version&&<button type="button" onClick={()=>{setTitle(item.title);setBible(item.bible);setVersion(item.version);}}>Load saved Bible</button>}
    <fieldset className="form ai-fields" disabled={busy||item.version>version}>
      <label>Series title<input value={title} required maxLength={100} onChange={e=>setTitle(e.target.value)}/></label>
      {([['premise','Series premise',1000],['visualStyle','Visual style and tone',700],['world','World rules and lore',1800],
        ['seasonArc','Season arc',1000],['unresolved','Unresolved threads',1000]] as const).map(([key,label,max])=>
        <label key={key}>{label}<textarea rows={2} value={b[key]} maxLength={max} onChange={e=>change(key,e.target.value)}/></label>)}
      <details><summary>Recurring characters</summary>
        {b.characters.map((c,i)=><fieldset className="source-row creative-fields" key={i}>
          <legend>{c.name||'New character'}</legend>
          {([['name','Name',70],['appearance','Appearance',500],['voice','Voice and delivery',200],['powers','Powers and progression',400],
            ['limits','Limits and consequences',400],['relationships','Relationships',400]] as const).map(([key,label,max])=>
            <label key={key}>{label}<textarea rows={2} value={c[key]} maxLength={max} onChange={e=>character(i,key,e.target.value)}/></label>)}
          <button type="button" onClick={()=>change('characters',b.characters.filter((_,j)=>j!==i))}>Remove character</button>
        </fieldset>)}
        <button type="button" disabled={b.characters.length>=12} onClick={()=>change('characters',[...b.characters,{...blankCharacter}])}>Add recurring character</button>
      </details>
      <details><summary>Approved reusable assets</summary>
        {library.filter(a=>a.approved).map(a=><label className="checkline" key={a.id}>
          <input type="checkbox" checked={b.assetIds.includes(a.id)} onChange={e=>change('assetIds',e.target.checked?[...b.assetIds,a.id]:b.assetIds.filter(id=>id!==a.id))}/>
          {a.title} · {a.role}
        </label>)}
        {!library.some(a=>a.approved)&&<p>Approve assets in the shared library before linking them.</p>}
      </details>
      <details><summary>Canonical facts</summary>
        <p>Use a stable name for each world rule or historical fact. Episodes can propose additions for approval.</p>
        <Facts facts={b.facts} change={f=>change('facts',f)}/>
      </details>
      <button className="primary">Save Bible</button>
    </fieldset>
  </form>;
}

function EpisodeEditor({episode,refresh,open}:{episode:Episode;refresh:()=>void;open:()=>void}){
  const [title,setTitle]=useState(episode.title),[outline,setOutline]=useState(episode.outline);
  const [proposed,setProposed]=useState(episode.proposed);
  const [conflicts,setConflicts]=useState<Conflict[]>([]),[version,setVersion]=useState(episode.version);
  const [busy,setBusy]=useState(''),[status,setStatus]=useState(''),[error,setError]=useState('');
  const [confirm,setConfirm]=useState(false);
  async function apply(op:'check'|'save'|'approve'){
    setBusy(op==='check'?'Checking continuity':op==='save'?'Saving episode outline':'Approving episode canon');
    setError('');setStatus('');
    try{
      const r=await request<{episode?:Episode;conflicts:Conflict[]}>('/episodes/'+episode.id+'/'+op,{version,title,outline,proposed,confirmCanon:confirm});
      setConflicts(r.conflicts);
      if(r.episode){setVersion(r.episode.version);refresh();}
      setStatus(op==='check'?(r.conflicts.length?'Resolve the listed canon conflicts.':'No exact fact conflicts found.'):
        op==='approve'?'Episode canon approved.':'Episode saved.');
    }catch(e){setError(e instanceof Error?e.message:'Episode action failed.');}
    finally{setBusy('');}
  }
  return <section className="panel artwork-panel" aria-label="Episode editor">
    <div className="line"><h2>Season {episode.season} · Episode {episode.number}</h2><button onClick={open}>Open project <ArrowRight size={16}/></button></div>
    {episode.approved&&<span className="tag completed"><Check size={14}/> Canon approved</span>}
    {busy&&<Progress label={busy}/>}
    {error&&<p className="error" role="alert">{error}</p>}
    {status&&<p role="status">{status}</p>}
    {!!conflicts.length&&<ul className="art-links">{conflicts.map(f=><li key={f.key}><strong>{f.key}</strong>
      <p>Approved: {f.current}</p><p>Proposed: {f.proposed}</p></li>)}</ul>}
    {episode.version>version&&<button onClick={()=>{setVersion(episode.version);setTitle(episode.title);setOutline(episode.outline);setProposed(episode.proposed);setConfirm(false);}}>Load saved episode</button>}
    <fieldset className="form ai-fields" disabled={!!busy||!!episode.approved||episode.version>version}>
      <label>Episode title<input value={title} maxLength={100} onChange={e=>setTitle(e.target.value)}/></label>
      <label>Episode outline<textarea rows={4} value={outline} maxLength={1800} onChange={e=>setOutline(e.target.value)}/></label>
      <details><summary>Proposed canon</summary><p>Only approve changes intended to become shared canon.</p>
        <Facts facts={proposed} change={setProposed} disabled={!!episode.approved}/></details>
      <div className="inline"><button onClick={()=>void apply('check')}>Check continuity</button><button onClick={()=>void apply('save')}>Save episode</button></div>
      <label className="checkline"><input type="checkbox" checked={confirm} onChange={e=>setConfirm(e.target.checked)}/> I approve these additions to canon</label>
      <button className="primary" disabled={!confirm||!outline.trim()} onClick={()=>void apply('approve')}>Approve episode canon</button>
    </fieldset>
  </section>;
}

export function SeriesStudio({shows,projects,library,refresh,openProject,createProject,canCreateProject}:{
  shows:Series[];projects:Project[];library:LibraryEntry[];refresh:()=>void;openProject:(p:Project)=>void;createProject:()=>void;canCreateProject:boolean;
}){
  const [show,setShow]=useState(''),[episode,setEpisode]=useState(''),[tab,setTab]=useState<'bible'|'episodes'>('bible');
  const [title,setTitle]=useState(''),[project,setProject]=useState(''),[season,setSeason]=useState(1),[number,setNumber]=useState(1);
  const [busy,setBusy]=useState(''),[error,setError]=useState('');
  const active=shows.find(s=>s.id===show)??shows[0];
  const selected=active?.episodes.find(e=>e.id===episode)??active?.episodes[0];
  const available=projects.filter(p=>p.kind==='Original series'&&!shows.some(s=>s.episodes.some(e=>e.project_id===p.id)));
  async function perform(label:string,path:string,body:unknown,done:(id:string)=>void){
    setBusy(label);setError('');
    try{done((await request<{id:string}>(path,body)).id);refresh();}
    catch(e){setError(e instanceof Error?e.message:'Series action failed.');}
    finally{setBusy('');}
  }
  return <section className="series-studio">
    <h1>Series Studio</h1><p className="muted">Keep recurring characters, world rules and episode canon together.</p>
    {busy&&<Progress label={busy}/>}
    {error&&<p className="error" role="alert">{error}</p>}
    <form className="inline" onSubmit={e=>{e.preventDefault();void perform('Creating series','/series',{title},id=>{setShow(id);setTitle('');setTab('bible');});}}>
      <input required aria-label="New series title" placeholder="Series title" value={title} maxLength={100} onChange={e=>setTitle(e.target.value)}/>
      <button className="primary" disabled={!!busy}><Plus size={16}/> Create series</button>
      {!!shows.length&&<select aria-label="Selected series" value={active?.id??''} onChange={e=>{setShow(e.target.value);setEpisode('');}}>
        {shows.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select>}
    </form>
    {active&&<>
      <div className="panel line"><strong>{active.title}</strong><small>{active.episodes.length} episode(s) · {active.episodes.filter(e=>e.approved).length} canon approved</small>
        <small>{active.usage.reported?active.usage.reported+' of '+active.usage.jobs+' jobs reported usage · '+
          (active.usage.input??'unknown')+' input / '+(active.usage.output??'unknown')+' output tokens':'No provider usage reported'}</small></div>
      <div className="segments"><button aria-pressed={tab==='bible'} onClick={()=>setTab('bible')}>Bible</button>
        <button aria-pressed={tab==='episodes'} onClick={()=>setTab('episodes')}>Episodes</button></div>
      {tab==='bible'?<BibleEditor key={active.id} item={active} library={library} refresh={refresh}/>:<>
        <form className="panel form" onSubmit={e=>{e.preventDefault();void perform('Linking the episode','/series/'+active.id+'/episodes',
          {projectId:project,season,number},id=>{setEpisode(id);setProject('');setNumber(n=>n+1);});}}>
          <h2>Link episode project</h2>
          <label>Original series project<select aria-label="Original series project" required value={project} onChange={e=>setProject(e.target.value)}>
            <option value="">Select project</option>{available.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}
          </select></label>
          {!available.length&&<button type="button" disabled={!canCreateProject} onClick={createProject}>Create an Original series project</button>}
          <label>Season number<input type="number" min={1} max={99} value={season} required onChange={e=>setSeason(Number(e.target.value))}/></label>
          <label>Episode number<input type="number" min={1} max={999} value={number} required onChange={e=>setNumber(Number(e.target.value))}/></label>
          <button disabled={!!busy||!project}>Link episode</button>
        </form>
        {selected&&<>
          <select aria-label="Selected episode" value={selected.id} onChange={e=>setEpisode(e.target.value)}>
            {active.episodes.map(e=><option key={e.id} value={e.id}>S{e.season} E{e.number} · {e.title}</option>)}
          </select>
          <EpisodeEditor key={selected.id} episode={selected} refresh={refresh} open={()=>{
            const p=projects.find(p=>p.id===selected.project_id);if(p)openProject(p);
          }}/>
        </>}
      </>}
    </>}
  </section>;
}
