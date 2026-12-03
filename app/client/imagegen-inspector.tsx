import {useEffect,useState} from 'react';
import {CutoutEraser} from './cutout-eraser.tsx';
import {request} from './api.ts';
import {ComputeConfirmDialog,localImageEstimate,localImageUsage,localImageWork} from './ai-confirm.tsx';
import {Progress} from './progress.tsx';
import type {Asset,BatchPlan,ImageGenRequirement} from '../shared/model.ts';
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
    <button type="button" disabled={!current} onClick={()=>onGenerate({...options,seed:item.seed})}>Generate corrected candidate</button>
    <small>Re-inspect after changing settings to check the final method and capabilities. Approved artwork and older versions are retained.</small>
  </fieldset>}
  {error&&<p role="alert" className="error">{error}</p>}
 </details>;
}
export function ReferenceWorkspace({projectId,rows,focusIds=[],results,onChange,busy,onWorkChange}:{projectId:string;rows:ImageGenRequirement[];focusIds?:string[];results:{id:string;requirement_id?:string|null;meta:{seed:number;label:string;flags:string[];alpha?:boolean;matteMethod?:string;identityRevision?:string;inspection?:{blocking?:string[]}}}[];onChange:()=>Promise<void>;busy:boolean;onWorkChange?:(label:string)=>void}){
 const [work,setWork]=useState(''),[error,setError]=useState(''),[savedCutout,setSavedCutout]=useState('');
 const [erase,setErase]=useState('');
 const barLabel=/^(Approving|Refining|Restoring approved|Saving edited cutout)/.test(work)?work:'';
 useEffect(()=>{onWorkChange?.(barLabel);},[barLabel,onWorkChange]);
 useEffect(()=>()=>onWorkChange?.(''),[onWorkChange]);
 async function act(name:string,path:string,body:unknown){setWork(name);setError('');setSavedCutout('');try{const result=await request<{id?:string}>(path,body);await onChange();if(/\/(refine-cutout|edit-cutout)$/.test(path)&&result.id)setSavedCutout(result.id);}catch(e){setError((e as Error).message);}finally{setWork('');}}
 const [approvedCutout,setApprovedCutout]=useState<{id:string;name:string;tight:boolean}|null>(null);
 const [asking,setAsking]=useState<{name:string;body:{scope:string;requirementIds:string[]};plan:BatchPlan}|null>(null);
 async function planReference(r:ImageGenRequirement){
   const body={scope:'selected',requirementIds:[r.id]};
   setWork('Estimating reference generation');setError('');
   try{const plan=await request<BatchPlan>('/projects/'+projectId+'/imagegen/plan',body);setAsking({name:r.name,body,plan});}
   catch(e){setError((e as Error).message);}finally{setWork('');}
 }
 const visible=rows.filter(r=>!focusIds.length||focusIds.includes(r.id));
 const media=(id:string)=>'/api/assets/'+encodeURIComponent(id);
 const labels={background:'Environment',character:'Character',object:'Object'};
 return <section className="reference-workspace form" aria-label="Reference review">
  <div className="reference-workspace-intro">
    <div><h3>Identity references</h3><p>1. Create or choose an image. 2. Approve it. 3. Generate scene artwork.</p></div>
    <button type="button" disabled={busy||!!work} onClick={()=>void act('Finding required references','/projects/'+projectId+'/asset-list/sync',{})}>Refresh reference list</button>
  </div>
  {work&&(!barLabel||!onWorkChange)&&<Progress label={work}/>} {error&&<p className="error" role="alert">{error}</p>}
  {!visible.length&&<p className="muted">No references are listed yet. Refresh the list to find the identities in your plan.</p>}
  <div className="reference-review-grid">{visible.map(r=>{
    const owner=rows.find(x=>x.id===r.identity_source),current=owner??r;
    const variants=results.filter(c=>c.requirement_id===current.id);
    const pending=variants.filter(c=>c.id!==current.chosen_asset_id&&!c.meta.inspection?.blocking?.length&&
      (c.meta.identityRevision?c.meta.identityRevision===current.identityRevision:!current.referenceStale));
    const earlier=variants.filter(c=>c.id!==current.chosen_asset_id&&!pending.some(p=>p.id===c.id));
    const ready=!!current.chosen_asset_id&&!r.referenceStale;
    const stage=ready?'Approved and reusable':pending.length?'Ready to review':r.referenceStale?'Outdated reference':'Needs an image';
    const candidateCard=(c:(typeof results)[number],canApprove:boolean)=><div className="reference-candidate" key={c.id}>
      <img loading="lazy" src={media(c.id)} alt={r.name+' reference candidate'} className={c.meta.alpha?'reference-alpha-preview':undefined}/>
      <small>{c.meta.matteMethod==='manual-erase-v1'?'Edited cutout':c.meta.matteMethod?.startsWith('mac-subject-')?'Refined cutout':'Candidate'} · seed {c.meta.seed}</small>
      {savedCutout===c.id&&<p role="status">Refined cutout ready. Approval has not changed.</p>}
      {c.meta.flags?.map((flag,i)=><small key={i}>{flag}</small>)}
      <div className="inline">
        {canApprove&&!owner&&<button className="primary" type="button" disabled={busy||!!work} onClick={()=>void act('Approving reference','/asset-list/'+r.id+'/approve',{resultId:c.id})}>Approve this reference</button>}
        {canApprove&&r.kind!=='background'&&!owner&&c.meta.alpha&&<button type="button" disabled={busy||!!work} onClick={()=>setErase(c.id)}>Erase background</button>}
        {r.kind!=='background'&&!owner&&c.meta.matteMethod!=='mac-subject-v1'&&<button type="button" disabled={busy||!!work} onClick={()=>void act('Refining cutout on your Mac','/imagegen/results/'+c.id+'/refine-cutout',{})}>Refine cutout</button>}
      </div>
    </div>;
    return <article className="reference-review-card" key={r.id}>
      <header><div><small>{labels[r.kind]}</small><h4>{r.name}</h4></div><span className={'pill '+(ready?'good':'neutral')}>{stage}</span></header>
      <p>{owner?'Shares '+owner.name+'’s reference. Changes are approved on '+owner.name+'’s card.':ready?'This approved image can be reused wherever this identity appears.':pending.length?'Review the candidate below, then approve the version you want to use.':r.referenceStale?'The plan’s appearance changed. Keep the old image in history and choose a current reference.':'Create a reference candidate before generating artwork that uses this identity.'}</p>
      {current.chosen_asset_id&&<details open={ready&&!pending.length}><summary>{ready?'Approved reference':'Earlier approved reference'}</summary>
        <img loading="lazy" className="reference-alpha-preview" src={media(current.chosen_asset_id)} alt={current.name+' approved reference'}/>
      </details>}
      {r.chosen_asset_id&&!owner&&r.kind!=='background'&&<div className="inline">
        {variants.some(c=>c.id===r.chosen_asset_id&&c.meta.alpha)&&<button type="button" disabled={busy||!!work} onClick={()=>setErase(r.chosen_asset_id!)}>Erase background</button>}
        <button type="button" disabled={busy||!!work} onClick={()=>{
          const chosen=variants.find(c=>c.id===r.chosen_asset_id);
          setApprovedCutout({id:r.chosen_asset_id!,name:r.name,tight:!!chosen?.meta.matteMethod?.startsWith('mac-subject-')});
        }}>Refine approved image’s cutout</button>
      </div>}
      {!owner&&<div className="inline"><button type="button" className={!ready&&!pending.length?'primary':undefined} disabled={busy||!!work} onClick={()=>void planReference(r)}>{pending.length||ready?'Generate another reference':'Generate reference candidate'}</button></div>}
      {!!pending.length&&<div className="reference-candidate-list">
        {pending.slice(0,1).map(c=>candidateCard(c,true))}
        {pending.length>1&&<details><summary>More candidates ({pending.length-1})</summary>{pending.slice(1).map(c=>candidateCard(c,true))}</details>}
      </div>}
      <details className="soft-details"><summary>Identity settings and history</summary>
        {r.description&&<p>{r.description}</p>}
        <label>Share physical identity with<select disabled={busy||!!work} value={r.identity_source??''} onChange={e=>void act('Saving shared identity','/asset-list/'+r.id+'/update',{identitySource:e.target.value||null})}><option value="">Own identity</option>{rows.filter(x=>x.id!==r.id&&x.kind===r.kind&&!x.identity_source).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        {!!earlier.length&&<details><summary>Older or invalid candidates ({earlier.length})</summary>{earlier.map(c=>candidateCard(c,false))}</details>}
        {!!r.versions?.length&&<details><summary>Reference version history</summary>{r.versions.map(v=><div key={v.version}><small>v{v.version} · seed {v.metadata.seed}</small><button type="button" disabled={busy||!!work||!!owner||r.chosen_asset_id===v.asset_id&&!r.referenceStale} onClick={()=>void act('Restoring approved reference','/asset-list/'+r.id+'/approve',{resultId:v.asset_id,confirmCurrentIdentity:r.referenceStale===true})}>{r.referenceStale?'Confirm this version matches the current identity':'Restore this reference'}</button></div>)}</details>}
      </details>
    </article>;
  })}</div>
  {erase&&<CutoutEraser src={media(erase)} onClose={()=>setErase('')} onSave={strokes=>{const id=erase;setErase('');void act('Saving edited cutout','/imagegen/results/'+id+'/edit-cutout',{strokes});}}/>}
  {approvedCutout&&<ComputeConfirmDialog title={`Refine the approved cutout for ${approvedCutout.name}?`} confirm="Refine cutout"
    lines={[approvedCutout.tight?'Your Mac tries a tighter cleanup from the original. Review the edges before approving.':'Your Mac refines the existing artwork without generating another image.',
      'Uses 0 LLM tokens. The approved reference remains in use until you approve a different version.']}
    onCancel={()=>setApprovedCutout(null)} onConfirm={()=>{const id=approvedCutout.id;setApprovedCutout(null);void act('Refining cutout on your Mac','/imagegen/results/'+id+'/refine-cutout',{});}}/>}
  {asking&&<ComputeConfirmDialog title={`Generate a reference for ${asking.name}?`} confirm="Confirm generation"
    lines={['One reference image. Existing drafts and approved references are kept.',localImageEstimate(asking.plan.images,asking.plan.estimateSeconds),localImageUsage,localImageWork]}
    onCancel={()=>setAsking(null)} onConfirm={()=>{const body=asking.body;setAsking(null);void act('Generating reference','/projects/'+projectId+'/imagegen/batch',{...body,confirm:true});}}/>}
 </section>;
}
