import { useEffect, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { request } from './api.ts';
import { Progress } from './progress.tsx';
import { blankKit, limits, localDraft, parseTags, platformNames, platformText, platforms } from '../shared/publish.ts';
import type { Platform, PublishKit } from '../shared/publish.ts';
import type { Asset, Project, Scene } from '../shared/model.ts';
import type { Creative } from '../shared/creative.ts';
import type { ExportRecord } from '../shared/export.ts';

const textMax=(p:Platform)=>p==='tiktok'?limits.tiktok:p==='instagram'?limits.instagram:p==='facebook'?limits.facebook:limits.youtubeText;
/** Manual publishing metadata. Nothing is sent to any platform; the user uploads the downloaded files themselves. */
export function PublishKitPanel({project,scenes,assets,saved,plan,exports,refresh}:{project:Project;scenes:Scene[];assets:Asset[];
  saved?:PublishKit;plan?:Creative;exports:ExportRecord[];refresh:()=>void}){
  const base=saved??blankKit;
  const [kit,setKit]=useState<PublishKit>(base);
  const [tagText,setTagText]=useState(base.hashtags.join(' '));
  const [platform,setPlatform]=useState<Platform>('youtube');
  const [busy,setBusy]=useState('');
  const [status,setStatus]=useState('');
  const [error,setError]=useState('');
  const dirty=JSON.stringify({...kit,version:0})!==JSON.stringify({...base,version:0});
  const conflict=!!saved&&saved.version>kit.version;
  useEffect(()=>{if(saved&&saved.version>kit.version&&!dirty){setKit(saved);setTagText(saved.hashtags.join(' '));}},[saved?.version]);
  const images=assets.filter(a=>a.mime.startsWith('image/')&&scenes.some(s=>s.id===a.scene_id));
  const done=exports.filter(e=>e.project_id===project.id&&e.state==='completed'&&!e.options.sceneId&&e.result&&!e.sequenceStale).sort((a,b)=>b.updated-a.updated)[0];
  const patch=(v:Partial<PublishKit>)=>setKit(old=>({...old,...v}));
  const meta=kit.platforms[platform];
  const setMeta=(v:Partial<{title:string;text:string}>)=>patch({platforms:{...kit.platforms,[platform]:{...meta,...v}}});
  function fromPlan(){
    const d=localDraft(project.title,plan?.draft?.logline??'',project.kind,plan?.config.genre??[]);
    setKit({...d,version:kit.version,thumbnailAssetId:kit.thumbnailAssetId});setTagText(d.hashtags.join(' '));
    setStatus('Filled from your plan and content type. Review, edit, then save. No AI request was made.');
  }
  async function save(){
    setBusy('Saving publishing kit');setError('');setStatus('');
    try{
      const r=await request<PublishKit>('/projects/'+project.id+'/publish',{version:kit.version,kit});
      setKit(r);setTagText(r.hashtags.join(' '));setStatus('Publishing kit saved.');
    }catch(e){setError(e instanceof Error?e.message:'Could not save the kit.');}
    finally{setBusy('');refresh();}
  }
  const count=(n:number,max:number)=><small className={n>max?'error':'muted'}>{n}/{max}</small>;
  return <section className="panel form publish-kit" aria-label="Publishing kit">
    <div className="line"><div><h2>Publishing kit</h2><p className="muted">Title, description, hashtags, thumbnail and platform text. Wanderer doesn’t publish for you: download the video and files, then upload them yourself.</p></div>
      <button disabled={!!busy} onClick={fromPlan}>Fill from plan</button></div>
    {busy&&<Progress label={busy}/>}
    {status&&<p role="status">{status}</p>}{error&&<p className="error" role="alert">{error}</p>}
    {conflict&&<div className="message">Another edit was saved. <button onClick={()=>{if(saved){setKit(saved);setTagText(saved.hashtags.join(' '));}}}>Load saved kit</button></div>}
    <fieldset className="form" disabled={!!busy||conflict}>
      <label>Video title {count(kit.title.length,limits.title)}<input value={kit.title} maxLength={limits.title} onChange={e=>patch({title:e.target.value})}/></label>
      <label>Description {count(kit.description.length,limits.description)}<textarea rows={4} value={kit.description} maxLength={limits.description} onChange={e=>patch({description:e.target.value})}/></label>
      <label>Hashtags {count(kit.hashtags.length,limits.hashtags)}<input value={tagText} placeholder="#folklore #shortfilm"
        onChange={e=>{setTagText(e.target.value);patch({hashtags:parseTags(e.target.value)});}}/></label>
      <label>Thumbnail<select value={kit.thumbnailAssetId??''} onChange={e=>patch({thumbnailAssetId:e.target.value||null})}>
        <option value="">None selected</option>{images.map(a=><option key={a.id} value={a.id}>{scenes.find(s=>s.id===a.scene_id)?.title??'Scene'} · {a.name}</option>)}</select></label>
      {kit.thumbnailAssetId&&<div className="inline"><img className="kit-thumb" src={'/api/assets/'+kit.thumbnailAssetId} alt="Selected thumbnail"/>
        <a href={'/api/assets/'+kit.thumbnailAssetId} download="Wanderer-thumbnail"><Download size={15}/> Download thumbnail</a></div>}
    </fieldset>
    <div className="inline">{done?.result?.srt?<a href={'/api/exports/'+done.id+'/srt'} download="Wanderer-captions.srt"><Download size={15}/> Subtitle file (SRT)</a>
      :<small className="muted">No subtitle file yet. Render with Captions set to “Separate SRT”.</small>}
      {done&&<a href={'/api/exports/'+done.id+'/mp4'} download="Wanderer-export.mp4"><Download size={15}/> Final video (MP4)</a>}</div>
    <div className="segments studio-tabs" role="tablist" aria-label="Platform metadata">{platforms.map(p=>
      <button key={p} role="tab" aria-selected={platform===p} aria-pressed={platform===p} onClick={()=>setPlatform(p)}>{platformNames[p]}</button>)}</div>
    <fieldset className="form" disabled={!!busy||conflict}>
      {(platform==='youtube'||platform==='facebook')&&<label>{platformNames[platform]} title {count(meta.title.length,limits.title)}
        <input value={meta.title} maxLength={limits.title} onChange={e=>setMeta({title:e.target.value})}/></label>}
      <label>{platform==='tiktok'||platform==='instagram'?'Caption':'Description'} {count(meta.text.length,textMax(platform))}
        <textarea rows={5} value={meta.text} maxLength={textMax(platform)} onChange={e=>setMeta({text:e.target.value})}/></label>
      <div className="inline"><button type="button" onClick={()=>setMeta({title:meta.title||kit.title,text:platformText(kit,platform)})}>Build from description and hashtags</button>
        <button type="button" onClick={()=>{void navigator.clipboard?.writeText(meta.text).then(()=>setStatus('Copied.'),()=>setError('The browser blocked copying. Select the text instead.'));}}><Copy size={15}/> Copy</button></div>
      {platform==='instagram'&&kit.hashtags.length>limits.hashtags&&<small className="error">Instagram allows at most {limits.hashtags} hashtags.</small>}
    </fieldset>
    <div className="inline"><button className="primary" disabled={!!busy||conflict||!dirty} onClick={()=>void save()}><Check size={16}/> Save publishing kit</button>
      {dirty&&<small>Unsaved changes</small>}</div>
    <small className="muted">AI generation of this metadata isn’t built yet. The “Publishing metadata” route can already be configured in Settings. Direct posting to YouTube, TikTok, Facebook or Instagram needs a supported, authenticated integration and your explicit authorization; none exists here.</small>
  </section>;
}
