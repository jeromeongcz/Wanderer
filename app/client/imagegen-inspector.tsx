import {useState} from 'react';
import {request} from './api.ts';
import {Progress} from './progress.tsx';
import type {Asset,ImageGenRequirement} from '../shared/model.ts';
export type CompiledImage={positive:string;negative:string;seed:number;width:number;height:number;checkpoint:string;method:string;denoise:number;reference:{asset:string;libraryId?:string;weight?:number;styleReference?:{asset:string;libraryId?:string;weight:number}}|null;source:{asset:string;mask?:string}|null;warnings:string[];routing:string;effectiveSettings?:{style:string;quality:string;poseGuidance:string;seedMode:string;frameContinuity:boolean;identityConsistency:boolean|null;inspection:string;retries:number};steps:number;cfg:number;sampler:string;scheduler:string};
type InspectorProps={base:string;scope:Record<string,unknown>;assets:Asset[];references:ImageGenRequirement[];busy:boolean;onGenerate:(options:Record<string,unknown>)=>void};
export function ImagePromptInspector(props:InspectorProps){
 return <ScopedImageInspector key={props.base+':'+JSON.stringify(props.scope)} {...props}/>;
}
function ScopedImageInspector({base,scope,assets,references,busy,onGenerate}:InspectorProps){
 const [item,setItem]=useState<CompiledImage|null>(null),[options,setOptions]=useState<Record<string,unknown>>({}),[work,setWork]=useState(false),[error,setError]=useState(''),[current,setCurrent]=useState(false);
 async function inspect(){setWork(true);setCurrent(false);setError('');try{const result=await request<{items:CompiledImage[]}>(base+'/inspect-generation',{...scope,...options});const candidate=result.items[0];if(!candidate||result.items.length!==1)throw new Error('Select exactly one frame to inspect.');setItem(candidate);setCurrent(true);}catch(e){setError((e as Error).message);}finally{setWork(false);}}
 const field=(key:string,value:unknown)=>{
   setCurrent(false);
   setOptions(v=>{const next={...v,[key]:value};if(value==='')delete next[key];return next;});
 };
 const assetName=(id:string)=>assets.find(a=>a.id===id)?.name??id;
 const refName=(ref:{asset:string;libraryId?:string;weight?:number}|null|undefined)=>ref?
   (references.find(r=>r.library_id===ref.libraryId)?.name??assetName(ref.asset))+(ref.weight===undefined?'':' (weight '+ref.weight+')'):'none';
 return <details className="form"><summary>Prompt inspector and targeted correction</summary>
  <button type="button" disabled={busy||work} onClick={()=>void inspect()}>Inspect final generation request</button>
  {work&&<Progress label="Compiling and checking installed capabilities"/>}
  {item&&<fieldset className="form" disabled={busy||work}>
    <p>{item.checkpoint} · {item.method} · {item.width}×{item.height} · {item.steps} steps · CFG {item.cfg} · {item.sampler} / {item.scheduler}</p>
    <small>{item.routing}. Seed: {item.seed}. Denoise: {item.denoise}. Identity reference: {refName(item.reference)}. Style reference: {refName(item.reference?.styleReference)}. Source: {item.source?assetName(item.source.asset):'none'}. Compiler uses no AI calls.</small>
    {!current&&<p role="status">Settings changed or inspection failed. Inspect again before generating.</p>}
    {item.effectiveSettings&&<small>{item.effectiveSettings.style} · {item.effectiveSettings.quality} quality · {item.effectiveSettings.seedMode} seed · pose guidance {item.effectiveSettings.poseGuidance} · frame continuity {item.effectiveSettings.frameContinuity?'on':'off'} · identity consistency {item.effectiveSettings.identityConsistency===null?'not applicable':item.effectiveSettings.identityConsistency?'on':'off'} · {item.effectiveSettings.inspection} inspection · {item.effectiveSettings.retries} allowed retries</small>}
    {item.warnings.map((w,i)=><small className="warn-text" key={i}>{w}</small>)}
    <label>Positive prompt<textarea rows={4} maxLength={4000} value={String(options.positive??item.positive)} onChange={e=>field('positive',e.target.value)}/></label>
    <label>Negative prompt<textarea rows={3} maxLength={4000} value={String(options.negative??item.negative)} onChange={e=>field('negative',e.target.value)}/></label>
    <label>Checkpoint override<input placeholder={item.checkpoint+' (automatic)'} value={String(options.checkpoint??'')} onChange={e=>field('checkpoint',e.target.value)}/></label>
    <label>Seed<input type="number" min={0} max={4294967295} value={Number(options.seed??item.seed)} onChange={e=>field('seed',Number(e.target.value))}/></label>
    <label>Approved reference<select value={String(options.referenceId??'')} onChange={e=>field('referenceId',e.target.value)}><option value="">Automatic</option>{references.filter(r=>r.library_id&&!r.referenceStale).map(r=><option key={r.id} value={r.library_id!}>{r.name}</option>)}</select></label>
    <label><input type="checkbox" checked={options.bypassConsistency===true} onChange={e=>field('bypassConsistency',e.target.checked)}/> Allow this frame only without its required identity reference</label>
    <label>Separate approved style reference<select value={String(options.styleReferenceId??'')} onChange={e=>field('styleReferenceId',e.target.value)}><option value="">None</option>{references.filter(r=>r.library_id&&!r.referenceStale).map(r=><option key={r.id} value={r.library_id!}>{r.name}</option>)}</select></label>
    <label>Source image for small changes or inpainting<select value={String(options.sourceId??'')} onChange={e=>field('sourceId',e.target.value)}><option value="">Automatic accepted preceding frame</option>{assets.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
    <label>Correction mask (PNG, transparent pixels mark region)<select value={String(options.maskId??'')} onChange={e=>field('maskId',e.target.value)}><option value="">No regional correction</option>{assets.filter(a=>a.mime==='image/png').map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
    <label>Denoise<input type="number" min={.01} max={1} step={.01} value={Number(options.denoise??item.denoise)} onChange={e=>field('denoise',Number(e.target.value))}/></label>
    <button type="button" disabled={!current} onClick={()=>{setCurrent(false);onGenerate({...options,seed:item.seed});}}>Generate corrected candidate</button>
    <small>Re-inspect after changing settings to check the final method and capabilities. Approved artwork and older versions are retained.</small>
  </fieldset>}
  {error&&<p role="alert" className="error">{error}</p>}
 </details>;
}
export function ReferenceWorkspace({projectId,rows,focusIds=[],results,onChange,busy}:{projectId:string;rows:ImageGenRequirement[];focusIds?:string[];results:{id:string;requirement_id?:string|null;meta:{seed:number;label:string;flags:string[]}}[];onChange:()=>Promise<void>;busy:boolean}){
 const [work,setWork]=useState(''),[error,setError]=useState('');
 async function act(name:string,path:string,body:unknown){setWork(name);setError('');try{await request(path,body);await onChange();}catch(e){setError((e as Error).message);}finally{setWork('');}}
 return <div className="form"><p>Approved identity references guide artwork. Generate missing references before scene frames, then review and approve each candidate.</p>
  <button type="button" disabled={busy||!!work} onClick={()=>void act('Finding required references','/projects/'+projectId+'/asset-list/sync',{})}>Find required references</button>
  <div className="sequence-gallery">{rows.filter(r=>!focusIds.length||focusIds.includes(r.id)).map(r=>{const owner=rows.find(x=>x.id===r.identity_source);const current=owner??r;return <details key={r.id}><summary>{r.name} · {r.referenceStale?'Outdated reference':r.identity_source?'Shared identity':r.chosen_asset_id?'Approved':'Needs reference'}</summary>
    <p>{r.description}</p>{r.referenceStale&&<p className="warn-text">The approved image may no longer match this identity. Generate a new reference or explicitly reapprove a compatible version.</p>}{owner&&<p>Uses {owner.name}’s reference. Approve or restore the reference on {owner.name}.</p>}
    {current.chosen_asset_id&&<img loading="lazy" src={'/api/assets/'+current.chosen_asset_id} alt={current.name+' approved reference'}/>}

    <label>Share physical identity with<select disabled={busy||!!work} value={r.identity_source??''} onChange={e=>void act('Saving shared identity','/asset-list/'+r.id+'/update',{identitySource:e.target.value||null})}><option value="">Own identity</option>{rows.filter(x=>x.id!==r.id&&x.kind===r.kind&&!x.identity_source).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
    <button type="button" disabled={busy||!!work} onClick={()=>void act('Generating reference','/projects/'+projectId+'/imagegen/batch',{scope:'selected',requirementIds:[r.identity_source??r.id]})}>Generate reference candidate</button>
    {results.filter(c=>c.requirement_id===r.id).map(c=><div key={c.id} className="form"><img loading="lazy" src={'/api/assets/'+c.id} alt={r.name+' reference'}/><small>{c.meta.label} · seed {c.meta.seed}</small>
      {c.meta.flags?.map((f,i)=><small key={i}>{f}</small>)}<button type="button" disabled={busy||!!work||!!r.identity_source||r.chosen_asset_id===c.id&&!r.referenceStale} onClick={()=>void act('Approving reference','/asset-list/'+r.id+'/approve',{resultId:c.id})}>Approve this reference</button></div>)}
    {!!r.versions?.length&&<details><summary>Reference version history</summary>{r.versions.map(v=><div key={v.version}><small>v{v.version} · seed {v.metadata.seed}</small><button type="button" disabled={busy||!!work||!!r.identity_source||r.chosen_asset_id===v.asset_id&&!r.referenceStale} onClick={()=>void act('Restoring approved reference','/asset-list/'+r.id+'/approve',{resultId:v.asset_id,confirmCurrentIdentity:r.referenceStale===true})}>{r.referenceStale?'Confirm this version matches the current identity':'Restore this reference'}</button></div>)}</details>}
  </details>;})}</div>
  {work&&<Progress label={work}/>} {error&&<p className="error" role="alert">{error}</p>}
 </div>;
}
