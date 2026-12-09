import {useState} from 'react';
import {Check,Image,Trash2} from 'lucide-react';
import {request} from './api.ts';
import {Progress} from './progress.tsx';
import type {LibraryEntry} from '../shared/model.ts';

const roles=['Background','Character','Object','Foreground layer','Reference sheet','Expression sheet','Action sheet','Motion clip','Other'];
const imgUrl=(id:string)=>'/api/assets/'+id;

export function ArtworkLibrary({entries,refresh,onDelete}:{entries:LibraryEntry[];refresh:()=>void;onDelete?:(entry:LibraryEntry)=>void}){
  const [q,setQ]=useState(''),[filter,setFilter]=useState(''),[busy,setBusy]=useState(''),[error,setError]=useState('');
  const shown=entries.filter(e=>(!filter||filter===e.role)&&[e.title,...e.tags].join(' ').toLowerCase().includes(q.trim().toLowerCase()));
  return <section className="panel artwork-panel" aria-label="Shared asset library">
    <div className="line"><h2>Shared library</h2><small>{entries.filter(e=>e.approved).length} approved</small></div>
    <p className="muted">Keep reusable artwork, references, and clips across projects. Approval never modifies the original file.</p>
    <div className="inline"><input aria-label="Search library" placeholder="Search by title or tag" value={q} onChange={e=>setQ(e.target.value)}/>
      <select aria-label="Filter asset role" value={filter} onChange={e=>setFilter(e.target.value)}><option value="">All roles</option>{roles.map(r=><option key={r}>{r}</option>)}</select></div>
    {error&&<p className="error" role="alert">{error}</p>}
    {!shown.length&&<p className="muted">No matching assets. Save one from a shot’s Artwork workspace.</p>}
    <div className="cards">{shown.map(e=><article className="library-card" key={e.id}>
      <div className="library-thumb">{e.mime.startsWith('image/')?<img src={imgUrl(e.asset_id)} alt={e.title} loading="lazy"/>:<Image size={25}/>}</div>
      <strong>{e.title}</strong><small>{e.role}{e.parent_id?' · New version':''}</small>
      <small>{e.license}</small>{e.tags.length>0&&<small>{e.tags.join(' · ')}</small>}
      <div className="inline"><a className="download-link" href={imgUrl(e.asset_id)} download={e.title+(e.mime==='image/png'?'.png':'')}>Download original</a>
      {onDelete&&<button className="icon" aria-label={'Delete '+e.title} title="Delete asset" onClick={()=>onDelete(e)}><Trash2 size={16}/></button>}
      {e.approved?<span className="tag completed"><Check size={13}/> Approved</span>:<button className="subtle" disabled={!!busy} onClick={async()=>{
        setBusy(e.id);setError('');try{await request('/library/'+e.id+'/approve',{});refresh();}
        catch(x){setError(x instanceof Error?x.message:'Could not approve asset.');}finally{setBusy('');}
      }}>Approve asset</button>}</div>
      {busy===e.id&&<Progress label="Saving asset approval"/>}
    </article>)}</div>
  </section>;
}
