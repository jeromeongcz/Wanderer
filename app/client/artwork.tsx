import { useState } from 'react';
import { Check, Image, LibraryBig, Plus, Sparkles } from 'lucide-react';
import { request } from './api.ts';
import { Progress } from './progress.tsx';
import { LocalImagePanel } from './imagegen.tsx';
import { AssetsNeededPanel } from './assets-needed.tsx';
import type { ArtLayer, Asset, ImageGenRequirement, ImageGenResult, ImageGenSettings, Job, LibraryEntry, Scene } from '../shared/model.ts';

const roles=['Background','Character','Foreground layer','Reference sheet','Expression sheet','Action sheet','Motion clip','Other'];
const presets=['Moonlit Ridge','Mist on the River','Foreground Foliage'];
const imgUrl=(id:string)=>'/api/assets/'+id;
export function Artwork({scene,asset,library,layers,job,refresh,format,imagegen,jobs,scenes}:{scene:Scene;asset?:Asset;library:LibraryEntry[];layers:ArtLayer[];job?:Job;refresh:()=>void;
  format:string;imagegen:{settings:ImageGenSettings;results:ImageGenResult[];requirements:ImageGenRequirement[]};jobs:Job[];scenes:Scene[]}){
  const [whats,setWhats]=useState<'assets'|'procedural'|'ai'|'prompt'|'reuse'|'save'>('assets');
  const [preset,setPreset]=useState(presets[0]);
  const [seed,setSeed]=useState(138);
  const [prompt,setPrompt]=useState('');
  const [id,setId]=useState('');
  const [role,setRole]=useState('Background');
  const [title,setTitle]=useState(asset?.name??'');
  const [license,setLicense]=useState('');
  const [tags,setTags]=useState('');
  const [parent,setParent]=useState('');
  const [busy,setBusy]=useState('');
  const [feedback,setFeedback]=useState('');
  const [error,setError]=useState('');
  const approved=library.filter(x=>!!x.approved);
  const linked=layers.filter(x=>x.scene_id===scene.id).flatMap(x=>library.find(l=>l.id===x.item_id)??[]);
  const go=async<T,>(name:string,path:string,body:unknown,done:(r:T)=>void)=>{
    setBusy(name);setError('');setFeedback('');
    try {done(await request<T>(path,body));}
    catch(e){setError(e instanceof Error?e.message:'Artwork action failed.');}
    finally{setBusy('');refresh();}
  };
  const path='/scenes/'+scene.id+'/artwork/';
  const group=whats==='assets'?'plan':whats==='reuse'||whats==='save'?'library':'picture';
  const reqs=(imagegen.requirements??[]).filter(r=>r.project_id===scene.project_id);
  const imagesOf=(r:ImageGenRequirement)=>imagegen.results.some(x=>x.requirement_id===r.id);
  const bg=reqs.find(r=>r.kind==='background'&&r.scenes.includes(scene.id));
  const sceneChars=reqs.filter(r=>r.kind==='character'&&r.scenes.includes(scene.id));
  const required=reqs.filter(r=>r.required);
  const flow=[{label:'assets planned',value:String(reqs.length),done:reqs.length>0},
    {label:'with images',value:`${reqs.filter(r=>r.chosen_asset_id||imagesOf(r)).length} of ${reqs.length}`,done:reqs.length>0&&required.every(r=>r.chosen_asset_id||imagesOf(r))},
    {label:'approved',value:`${reqs.filter(r=>r.chosen_asset_id).length} of ${reqs.length}`,done:reqs.length>0&&required.every(r=>r.chosen_asset_id)},
    {label:'in this scene',value:`${linked.length} layer${linked.length===1?'':'s'}`,done:!!asset||linked.length>0}];
  return <section className="panel artwork-panel" aria-label="Scene artwork tools">
    <div className="line"><div><h2>Artwork &amp; Assets</h2><p className="muted">Plan what the story needs, make it on this computer, approve it, then it appears in your scenes.</p></div>
      <span className="tag">No AI tokens used</span></div>
    <ol className="art-flow" aria-label="Artwork progress for this project">
      {flow.map((s,i)=><li key={s.label} className={s.done?'done':''}><span className="art-flow-n">{s.done?<Check size={13}/>:i+1}</span><div><strong>{s.value}</strong><small>{s.label}</small></div></li>)}
    </ol>
    <div className="art-ready" aria-label="This scene">
      <span className={'chip '+(asset?'ok-chip':'warn-chip')}>{asset?'Scene picture set':'No scene picture yet'}</span>
      <span className={'chip '+(bg?(bg.chosen_asset_id?'ok-chip':'warn-chip'):'')}>{bg?`Background: ${bg.chosen_asset_id?'approved':imagesOf(bg)?'to review':'missing'}`:'Background: not in the asset list'}</span>
      <span className={'chip '+(sceneChars.length&&sceneChars.every(c=>c.chosen_asset_id)?'ok-chip':sceneChars.length?'warn-chip':'')}>Characters: {sceneChars.filter(c=>c.chosen_asset_id).length} of {sceneChars.length} approved</span>
    </div>
    <div className="art-steps" role="tablist" aria-label="Artwork steps">{([['plan','1','Plan assets','What the story needs','assets',Sparkles],['picture','2','Scene picture','Make this scene’s image','ai',Image],['library','3','Library & layers','Reuse and keep','reuse',LibraryBig]] as const)
      .map(([key,n,label,sub,first,Icon])=><button key={key} role="tab" aria-selected={group===key} aria-pressed={group===key} className="art-step" disabled={!!busy} onClick={()=>{if(group!==key)setWhats(first);setError('');setFeedback('');}}>
        <span className="art-step-icon"><Icon size={18}/></span><span className="art-step-text"><strong><span className="muted">{n}</span> {label}</strong><small>{sub}</small></span></button>)}</div>
    {group==='picture'&&<div className="segments art-methods" aria-label="How to make the scene picture">{([['ai','Generate with ComfyUI'],['procedural','Local raster preset'],['prompt','Prompt for another tool']] as const)
      .map(([key,label])=><button key={key} disabled={!!busy} aria-pressed={whats===key} onClick={()=>{setWhats(key);setError('');setFeedback('');}}>{label}</button>)}</div>}
    {group==='library'&&<div className="segments art-methods" aria-label="Library actions">{([['reuse','Reuse an approved asset'],['save','Save this picture to the library']] as const)
      .map(([key,label])=><button key={key} disabled={!!busy} aria-pressed={whats===key} onClick={()=>{setWhats(key);setError('');setFeedback('');}}>{label}</button>)}</div>}
    {busy&&<Progress label={busy}/>}
    {feedback&&<p role="status">{feedback}</p>}
    {error&&<p className="error" role="alert">{error}</p>}
    {whats==='procedural'&&<form className="form" onSubmit={e=>{e.preventDefault();void go<{reused?:boolean}>('Starting local artwork',path+'generate',{preset,seed},
      r=>setFeedback(r.reused?'Existing raster reused.':'Drawing locally. See progress in Jobs.'));}}>
      <label>Raster preset<select value={preset} onChange={e=>setPreset(e.target.value)}>{presets.map(p=><option key={p}>{p}</option>)}</select></label>
      <label>Seed<input type="number" min={0} max={999999} value={seed} required onChange={e=>setSeed(Number(e.target.value))}/></label>
      <p className="muted">Changing the seed changes the look. The same seed and preset reuse the prior draft for this scene, with a 24-draft project limit.</p>
      <button className="primary" disabled={!!busy||!!job}>Create local raster</button>
    </form>}
    {whats==='assets'&&<AssetsNeededPanel projectId={scene.project_id} scenes={scenes} scene={scene} settings={imagegen.settings} requirements={imagegen.requirements??[]}
      results={imagegen.results} jobs={jobs} library={library} refresh={refresh} setFeedback={setFeedback} setError={setError}/>}
    {whats==='ai'&&<LocalImagePanel scene={scene} format={format} settings={imagegen.settings} results={imagegen.results} jobs={jobs} library={library}
      refresh={refresh} setFeedback={setFeedback} setError={setError}/>}
    {whats==='prompt'&&<div className="form"><p>Copy this prompt to your own generator, then use Import Preview. Wanderer won’t send the prompt for you.</p>
      <button disabled={!!busy} onClick={()=>void go<{text:string}>('Preparing artwork prompt',path+'prompt',{},r=>setPrompt(r.text))}>Prepare local prompt</button>
      {prompt&&<label>Prompt<textarea readOnly value={prompt} rows={7} onFocus={e=>e.currentTarget.select()}/></label>}
    </div>}
    {whats==='reuse'&&<form className="form" onSubmit={e=>{e.preventDefault();void go<{linked?:boolean}>('Reusing library asset',path+'attach',{id},r=>
      setFeedback(r.linked?'Linked as a scene layer or reference.':'Scene asset selected.'));}}>
      <label>Approved library asset<select required value={id} onChange={e=>setId(e.target.value)}><option value="">Choose a library asset</option>
        {approved.map(x=><option value={x.id} key={x.id}>{x.title} · {x.role}</option>)}</select></label>
      {!approved.length&&<p>Review an item in Assets to make it available here.</p>}
      <button disabled={!id||!!busy||!!job}><Plus size={15}/> Use in scene</button>
    </form>}
    {whats==='save'&&<form className="form" onSubmit={e=>{e.preventDefault();if(!asset)return;void go<{reused:boolean}>('Saving library entry','/assets/'+asset.id+'/library',
      {title,role,license,tags:tags.split(',').map(x=>x.trim()).filter(Boolean),parent:parent||null},
      r=>setFeedback(r.reused?'This file is already in the library for this role.':'Saved as a draft. Open Assets to review and approve it.'));}}>
      {!asset?<p>Import or create a scene asset first.</p>:<>
        <p>Save the current preview as a reusable, versioned asset. Only save media you hold the rights to use.</p>
        <label>Library title<input required maxLength={100} value={title} onChange={e=>setTitle(e.target.value)}/></label>
        <label>Asset role<select value={role} onChange={e=>{setRole(e.target.value);setParent('');}}>{roles.map(r=><option key={r}>{r}</option>)}</select></label>
        <label>License or rights note<input required maxLength={200} value={license} onChange={e=>setLicense(e.target.value)} placeholder="Original artwork or license reference"/></label>
        <label>Tags (comma separated)<input maxLength={240} value={tags} onChange={e=>setTags(e.target.value)}/></label>
        <label>Version of<select value={parent} onChange={e=>setParent(e.target.value)}><option value="">New library entry</option>
          {library.filter(x=>x.role===role).map(x=><option key={x.id} value={x.id}>{x.title}</option>)}</select></label>
        <button disabled={!!busy}><LibraryBig size={15}/> Save asset for review</button>
      </>}
    </form>}
    {!!linked.length&&<div><h3>Scene layers &amp; references</h3><ul className="art-links">
      {linked.map(l=><li className="line" key={l.id}><span>{l.title} · {l.role}</span><button className="subtle" disabled={!!busy}
        onClick={()=>void go('Removing scene link',path+'detach',{id:l.id},()=>setFeedback('Link removed. The library asset was kept.'))}>Remove link</button></li>)}
    </ul></div>}
  </section>;
}

export function ArtworkLibrary({entries,refresh}:{entries:LibraryEntry[];refresh:()=>void}){
  const [q,setQ]=useState(''),[filter,setFilter]=useState(''),[busy,setBusy]=useState(''),[error,setError]=useState('');
  const shown=entries.filter(e=>(!filter||filter===e.role)&&[e.title,...e.tags].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
  return <section className="panel artwork-panel" aria-label="Shared asset library">
    <div className="line"><h2>Shared library</h2><small>{entries.filter(e=>e.approved).length} approved</small></div>
    <p className="muted">Keep reusable artwork, references, and clips across projects. Approval never modifies the original file.</p>
    <div className="inline"><input aria-label="Search library" placeholder="Search by title or tag" value={q} onChange={e=>setQ(e.target.value)}/>
      <select aria-label="Filter asset role" value={filter} onChange={e=>setFilter(e.target.value)}><option value="">All roles</option>{roles.map(r=><option key={r}>{r}</option>)}</select></div>
    {error&&<p className="error" role="alert">{error}</p>}
    {!shown.length&&<p className="muted">No matching assets. Save one from a scene’s Artwork &amp; Assets panel.</p>}
    <div className="cards">{shown.map(e=><article className="library-card" key={e.id}>
      <div className="library-thumb">{e.mime.startsWith('image/')?<img src={imgUrl(e.asset_id)} alt={e.title} loading="lazy"/>:<Image size={25}/>}</div>
      <strong>{e.title}</strong><small>{e.role}{e.parent_id?' · New version':''}</small>
      <small>{e.license}</small>{e.tags.length>0&&<small>{e.tags.join(' · ')}</small>}
      <div className="inline"><a href={imgUrl(e.asset_id)} download={e.title+(e.mime==='image/png'?'.png':'')}>Download original</a>
      {e.approved?<span className="tag completed"><Check size={13}/> Approved</span>:<button className="subtle" disabled={!!busy} onClick={async()=>{
        setBusy(e.id);setError('');try{await request('/library/'+e.id+'/approve',{});refresh();}
        catch(x){setError(x instanceof Error?x.message:'Could not approve asset.');}finally{setBusy('');}
      }}>Approve asset</button>}</div>
      {busy===e.id&&<Progress label="Saving asset approval"/>}
    </article>)}</div>
  </section>;
}
