import {useEffect,useState} from 'react';
import {request} from './api.ts';
import {ReferenceInspectDialog} from './reference-inspect.tsx';
import type {PromptCorrections} from './reference-inspect.tsx';
import {Progress} from './progress.tsx';
import {AiAssessment,useSavedReviews} from './artwork-review.tsx';
import {Popup} from './popup.tsx';
import {ArtworkThumbnail} from './frame-viewer.tsx';
import type {Asset,ImageGenRequirement} from '../shared/model.ts';
export type CompiledImage={inspectionReceipt:string;continuityDecision?:{reason:string;change:string;method:string;denoise:number};compiler?:{version:number;requiredOmissions?:string[];omissions?:{field:string;required:boolean;reason:string}[];visibleText?:string|null;textLimitation?:string|null;resolvedSpecification?:{fragments:{label:string;value:string;required:boolean}[];overrides:string[];visibleText:string|null};checkpointStrategy?:string;budgetEvidence?:{checkpoint:string|null;tokenizer:string;positiveCharacters:number;negativeCharacters:number;positiveWords:number;negativeWords:number;automaticCharacterBudget:number;automaticWordBudget:number;overConservativeBudget:boolean}};referenceSelection?:{selectedId:string|null;limitation:string;references:{id:string;name:string;kind:string;selected:boolean;reason:string}[]}|null;positive:string;negative:string;seed:number;width:number;height:number;checkpoint:string;method:string;denoise:number;reference:{asset:string;libraryId?:string;weight?:number;purpose?:string;startAt?:number;endAt?:number;reason?:string;styleReference?:{asset:string;libraryId?:string;weight:number}}|null;source:{asset:string;mask?:string}|null;warnings:string[];routing:string;effectiveSettings?:{style:string;quality:string;poseGuidance:string;seedMode:string;frameContinuity:boolean;identityConsistency:boolean|null;inspection:string;retries:number};steps:number;cfg:number;sampler:string;scheduler:string};
type InspectorProps={base:string;scope:Record<string,unknown>;assets:Asset[];references:ImageGenRequirement[];busy:boolean;onGenerate:(options:Record<string,unknown>)=>void;initial?:Record<string,unknown>};
export function ImagePromptInspector(props:InspectorProps){
 return <ScopedImageInspector key={props.base+':'+JSON.stringify(props.scope)} {...props}/>;
}
function ScopedImageInspector({base,scope,assets,references,busy,onGenerate,initial}:InspectorProps){
 const [item,setItem]=useState<CompiledImage|null>(null),[options,setOptions]=useState<Record<string,unknown>>(initial??{}),[work,setWork]=useState(false),[error,setError]=useState(''),[current,setCurrent]=useState(false);
 async function inspect(){setWork(true);setCurrent(false);setError('');try{const result=await request<{items:CompiledImage[]}>(base+'/inspect-generation',{...scope,...options});const candidate=result.items[0];if(!candidate||result.items.length!==1)throw new Error('Select exactly one frame to inspect.');setItem(candidate);setCurrent(true);}catch(e){setError((e as Error).message);}finally{setWork(false);}}
 const field=(key:string,value:unknown)=>{
   setCurrent(false);
   setOptions(v=>{const next={...v,[key]:value};if(value==='')delete next[key];return next;});
 };
 const assetName=(id:string)=>assets.find(a=>a.id===id)?.name??id;
 const refName=(ref:{asset:string;libraryId?:string;weight?:number}|null|undefined)=>ref?
   (references.find(r=>r.library_id===ref.libraryId)?.name??assetName(ref.asset))+(ref.weight===undefined?'':' (weight '+ref.weight+')'):'none';
 return <details className="form" open={!!initial}><summary>Prompt inspector and targeted correction</summary>{initial&&<p className="muted">The suggested prompt is filled in. Inspect the request to check it, then generate.</p>}
  <button type="button" disabled={busy||work} onClick={()=>void inspect()}>Inspect final generation request</button>
  {work&&<Progress label="Compiling and checking installed capabilities"/>}
  <fieldset className="form" disabled={busy||work}>
    {item&&<>
    <p>{item.checkpoint} · {item.method} · {item.width}×{item.height} · {item.steps} steps · CFG {item.cfg} · {item.sampler} / {item.scheduler}</p>
    <small>{item.routing}. Seed: {item.seed}. Denoise: {item.denoise}. Identity reference: {refName(item.reference)}. Style reference: {refName(item.reference?.styleReference)}. Source: {item.source?assetName(item.source.asset):'none'}. Compiler uses no AI calls.</small>
    {item.reference?.purpose&&<p className="muted">Reference purpose: {item.reference.purpose} · weight {item.reference.weight} · conditioning {item.reference.startAt}–{item.reference.endAt}. {item.reference.reason}</p>}
    {item.referenceSelection&&<details><summary>Reference selection</summary><p>{item.referenceSelection.limitation}</p><ul>{item.referenceSelection.references.map((r,i)=><li key={r.id+':'+i}><strong>{r.name}</strong> · {r.selected?'Selected':'Omitted'} · {r.reason}</li>)}</ul></details>}
    {!current&&<p role="status">Settings changed or inspection failed. Inspect again before generating.</p>}
    {item.effectiveSettings&&<small>{item.effectiveSettings.style} · {item.effectiveSettings.quality} quality · {item.effectiveSettings.seedMode} seed · pose guidance {item.effectiveSettings.poseGuidance} · frame continuity {item.effectiveSettings.frameContinuity?'on':'off'} · identity consistency {item.effectiveSettings.identityConsistency===null?'not applicable':item.effectiveSettings.identityConsistency?'on':'off'} · {item.effectiveSettings.inspection} inspection · {item.effectiveSettings.retries} allowed retries</small>}
    {(item.compiler?.version??0)>=6&&<p className="muted">Composition-first compiler. Complete visual fragments; exact tokenizer usage and visual quality are unverified. {item.compiler?.checkpointStrategy}</p>}
    {item.compiler?.budgetEvidence&&<p className="muted">Final prompt: {item.compiler.budgetEvidence.positiveCharacters} characters / {item.compiler.budgetEvidence.positiveWords} words; negative: {item.compiler.budgetEvidence.negativeCharacters} characters. Exact checkpoint tokenizer counts: unverified.</p>}{item.compiler?.resolvedSpecification&&<details><summary>Resolved visual specification</summary>{item.compiler.resolvedSpecification.overrides.length>0&&<p>Overrides: {item.compiler.resolvedSpecification.overrides.join(', ')}</p>}<dl>{item.compiler.resolvedSpecification.fragments.map((fragment,i)=><div key={fragment.label+':'+i}><dt><strong>{fragment.label}</strong>{fragment.required?' · essential':''}</dt><dd>{fragment.value}</dd></div>)}</dl></details>}
    {item.warnings.map((w,i)=><small className="warn-text" key={i}>{w}</small>)}
    </>}
    {!item&&<p className="muted">Correction controls are available before inspection. Leave optional values empty to use automatic settings.</p>}
    <label>Positive prompt<textarea rows={4} maxLength={4000} value={String(options.positive??item?.positive??'')} onChange={e=>field('positive',e.target.value)}/></label>
    <label>Negative prompt<textarea rows={3} maxLength={4000} value={String(options.negative??item?.negative??'')} onChange={e=>field('negative',e.target.value)}/></label>
    <label>Checkpoint override<input placeholder={item?.checkpoint?item.checkpoint+' (automatic)':'Automatic checkpoint'} value={String(options.checkpoint??'')} onChange={e=>field('checkpoint',e.target.value)}/></label>
    <label>Seed<input type="number" min={0} max={4294967295} value={String(options.seed??item?.seed??'')} onChange={e=>field('seed',e.target.value===''?'':Number(e.target.value))}/></label>
    <label>Approved reference<select value={String(options.referenceId??'')} onChange={e=>field('referenceId',e.target.value)}><option value="">Automatic</option>{references.filter(r=>r.library_id&&!r.referenceStale).map(r=><option key={r.id} value={r.library_id!}>{r.name}</option>)}</select></label>
    <label><input type="checkbox" checked={options.bypassConsistency===true} onChange={e=>field('bypassConsistency',e.target.checked)}/> Allow this frame only without its required identity reference</label>
    {<label className="checkline"><input type="checkbox" checked={options.compositionOnly===true} onChange={e=>{setCurrent(false);setOptions(old=>({...old,compositionOnly:e.target.checked,bypassConsistency:e.target.checked,referenceId:undefined}));}}/> Generate composition without identity-image conditioning (one frame only)</label>}
    <label className="checkline"><input type="checkbox" checked={options.independentComposition===true} onChange={e=>{setCurrent(false);setOptions(old=>({...old,independentComposition:e.target.checked,sourceId:undefined,maskId:undefined,denoise:undefined}));}}/> Independent composition (no preceding source)</label>
    <label className="checkline"><input type="checkbox" checked={options.pureTextToImage===true} onChange={e=>{setCurrent(false);setOptions(old=>({...old,pureTextToImage:e.target.checked,bypassConsistency:e.target.checked,compositionOnly:e.target.checked,independentComposition:e.target.checked,disableStyleReference:e.target.checked,referenceId:undefined,styleReferenceId:undefined,sourceId:undefined,maskId:undefined,poseAssetId:undefined,denoise:undefined,referenceWeight:undefined,referenceStart:undefined,referenceEnd:undefined}));}}/> Pure text-to-image (no identity, style, pose or source images; one frame only)</label>
    <label className="checkline"><input type="checkbox" checked={options.disableStyleReference===true} onChange={e=>{setCurrent(false);setOptions(old=>({...old,disableStyleReference:e.target.checked,styleReferenceId:undefined}));}}/> Disable style-image conditioning</label>
     <label>Separate approved style reference<select value={String(options.styleReferenceId??'')} onChange={e=>field('styleReferenceId',e.target.value)}><option value="">Automatic (if specified)</option>{references.filter(r=>r.library_id&&!r.referenceStale).map(r=><option key={r.id} value={r.library_id!}>{r.name}</option>)}</select></label>
    <label>Source image for small changes or inpainting<select value={String(options.sourceId??'')} onChange={e=>field('sourceId',e.target.value)}><option value="">Automatic accepted preceding frame</option>{assets.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
    <details><summary>Reference conditioning calibration</summary><p className="muted">Optional one-frame adjustments. Compare one change at a time; defaults are not measured presets.</p>{(['referenceWeight','referenceStart','referenceEnd'] as const).map((key,i)=><label key={key}>{['Identity reference weight','Sampling start (0–1)','Sampling end (0–1)'][i]}<input type="number" min={key==='referenceWeight'?.05:0} max={1} step={.05} placeholder={String((key==='referenceWeight'?item?.reference?.weight:key==='referenceStart'?item?.reference?.startAt:item?.reference?.endAt)??'Automatic')} value={String(options[key]??'')} onChange={e=>field(key,e.target.value===''?'':Number(e.target.value))}/></label>)}</details>
    <label>Correction mask (PNG, transparent pixels mark region)<select value={String(options.maskId??'')} onChange={e=>field('maskId',e.target.value)}><option value="">No regional correction</option>{assets.filter(a=>a.mime==='image/png').map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
    {<label>Visual change magnitude<select value={String(options.stateChange??'unknown')} onChange={e=>field('stateChange',e.target.value)}><option value="unknown">Automatic (unverified magnitude)</option><option value="subtle">Subtle adjustment</option><option value="structural">Significant physical change</option><option value="new-composition">Independent new composition</option></select></label>}
    {item?.continuityDecision&&<small>{item.continuityDecision.reason}</small>}
    <label>Optional local pose guide<select value={String(options.poseAssetId??'')} onChange={e=>field('poseAssetId',e.target.value)}><option value="">None</option>{assets.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
    <label>Denoise<input type="number" min={.01} max={1} step={.01} value={String(options.denoise??item?.denoise??'')} onChange={e=>field('denoise',e.target.value===''?'':Number(e.target.value))}/></label>
    <button type="button" disabled={busy||!current||!item} onClick={()=>{if(item)onGenerate({...options,seed:item.seed,inspectionReceipt:item.inspectionReceipt});}}>Generate corrected candidate</button>
    <small>Re-inspect after changing settings. The server rejects a changed inspected recipe instead of silently substituting its inputs. Approved artwork and older versions are retained.</small>
  </fieldset>
  {error&&<p role="alert" className="error">{error}</p>}
 </details>;
}
export function ReferenceWorkspace({projectId,rows,focusIds=[],results,onChange,busy,generateBusy,reviewBusy=busy,saved,pending:queuedPictures,onWorkChange}:{saved:ReturnType<typeof useSavedReviews>;reviewBusy?:boolean;projectId:string;rows:ImageGenRequirement[];focusIds?:string[];results:{id:string;requirement_id?:string|null;meta:{seed:number;positive?:string;negative?:string;model?:string;quality?:string;width?:number;height?:number;steps?:number;cfg?:number;sampler?:string;scheduler?:string;label:string;flags:string[];alpha?:boolean;matteMethod?:string;identityRevision?:string;inspection?:{blocking?:string[]}}}[];onChange:()=>Promise<void>;busy:boolean;generateBusy:boolean;pending:Map<string,string>;onWorkChange?:(label:string)=>void}){
 const [work,setWork]=useState(''),[error,setError]=useState(''),[note,setNote]=useState('');
 const barLabel=/^(Approving|Restoring approved)/.test(work)?work:'';
 useEffect(()=>{onWorkChange?.(barLabel);},[barLabel,onWorkChange]);
 useEffect(()=>()=>onWorkChange?.(''),[onWorkChange]);
 async function act(name:string,path:string,body:unknown){setWork(name);setError('');setNote('');try{const done=await request<{queued?:boolean;message?:string}>(path,body);await onChange();if(done?.queued)setNote(done.message??'');}catch(e){setError((e as Error).message);}finally{setWork('');}}
 const [asking,setAsking]=useState<{id:string;corrections?:PromptCorrections}|null>(null);
 const [popup,setPopup]=useState<{id:string;kind:'identity'|'review'|'older'|'versions'}|null>(null);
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
  {note&&<p role="status">{note}</p>}
  <div className="reference-review-grid">{visible.map(r=>{
    const owner=rows.find(x=>x.id===r.identity_source),current=owner??r;
    const variants=results.filter(c=>c.requirement_id===current.id);
    const pending=variants.filter(c=>c.id!==current.chosen_asset_id&&!c.meta.inspection?.blocking?.length&&
      (c.meta.identityRevision?c.meta.identityRevision===current.identityRevision:!current.referenceStale));
    const earlier=variants.filter(c=>c.id!==current.chosen_asset_id&&!pending.some(p=>p.id===c.id));
    const ready=current.referenceStatus==='approved';
    const stage=({approved:'Approved and reusable',review:'Needs approval',outdated:'Outdated reference',missing:'Needs an image',failed:'Failed: retry or replace'} as const)[current.referenceStatus??'missing'];
    const candidateCard=(c:(typeof results)[number],canApprove:boolean)=><div className="reference-candidate" key={c.id}>
      <ArtworkThumbnail className={c.meta.alpha?'checker':''} frame={{key:c.id,src:media(c.id),title:r.name+' reference candidate',note:'Saved reference candidate',alpha:!!c.meta.alpha}}/>
      <small>Candidate · seed {c.meta.seed}</small>
      {!owner&&c.meta.positive&&<button type="button" disabled={generateBusy||!!work||queuedPictures.has(r.id)} onClick={()=>{const {seed,positive,negative,model,quality,width,height,steps,cfg,sampler,scheduler}=c.meta;setAsking({id:r.id,corrections:{[r.id]:{seed,positive,negative,model,quality,width,height,steps,cfg,sampler,scheduler}}});}}>Regenerate with these settings</button>}
      {c.meta.flags?.map((flag,i)=><small key={i}>{flag}</small>)}
      <div className="inline">
        {canApprove&&!owner&&<button className="primary" type="button" disabled={busy||!!work} onClick={()=>void act('Approving reference','/asset-list/'+r.id+'/approve',{resultId:c.id})}>Approve this reference</button>}
      </div>
      <AiAssessment saved={saved} busy={reviewBusy||!!work} generateBusy={generateBusy||!!work||queuedPictures.has(r.id)}
        item={{key:'reference:'+r.id,kind:'reference',name:r.name,resultId:c.id,requirementId:r.id,asked:{direction:r.description??'',prompt:c.meta.positive??'',negative:c.meta.negative??''}}}
        inspector={(suggestion,done)=><ReferenceInspectDialog projectId={projectId} requirementIds={[r.id]} corrections={{[r.id]:suggestion}} onCancel={done}
          onGenerate={inspectionId=>{done();void act('Generating reference','/projects/'+projectId+'/imagegen/batch',{inspectionId,confirm:true});}}/>}/>
    </div>;
    // Main thumbnail: the approved image; otherwise the newest eligible draft (needs approval); otherwise an outdated or invalid image with no approval action.
    const mainImage=current.chosen_asset_id?{id:current.chosen_asset_id,label:ready?'Approved':'Earlier approved',tone:ready?'good':'neutral',alpha:true}
      :pending[0]?{id:pending[0].id,label:'Draft · Needs approval',tone:'neutral',alpha:!!pending[0].meta.alpha}
      :earlier[0]?{id:earlier[0].id,label:'Outdated or invalid · no approval',tone:'warn',alpha:!!earlier[0].meta.alpha}:null;
    return <article className="reference-review-card" key={r.id}>
      <header><div><small>{labels[r.kind]}</small><h4>{r.name}</h4></div><span className={'pill '+(ready?'good':'neutral')}>{stage}</span></header>
      <p>{owner?'Shares '+owner.name+'’s reference. Changes are approved on '+owner.name+'’s card.':ready?'This approved image can be reused wherever this identity appears.':pending.length?'Review the candidate below, then approve the version you want to use.':r.referenceStale?'The plan’s appearance changed. Keep the old image in history and choose a current reference.':'Create a reference candidate before generating artwork that uses this identity.'}</p>
      {mainImage?<figure className="reference-main-image">
        <ArtworkThumbnail className={mainImage.alpha?'checker':''} frame={{key:mainImage.id,src:media(mainImage.id),title:current.name+' · '+mainImage.label,note:mainImage.label,alpha:mainImage.alpha}}/>
        <figcaption><span className={'pill '+mainImage.tone}>{mainImage.label}</span></figcaption>
      </figure>:<p className="muted reference-no-image">No image yet.</p>}
      {!!pending.length&&<button type="button" className="primary" aria-haspopup="dialog" onClick={()=>setPopup({id:r.id,kind:'review'})}>{pending.length===1?'Review draft (1)':'Review drafts ('+pending.length+')'}</button>}
      {!owner&&<div className="inline"><button type="button" className={!ready&&!pending.length?'primary':undefined} disabled={generateBusy||!!work||queuedPictures.has(r.id)} onClick={()=>setAsking({id:r.id})}>{queuedPictures.get(r.id)??(pending.length||ready?'Generate another reference':'Generate reference candidate')}</button></div>}
      {!!r.versions?.length&&<button type="button" aria-haspopup="dialog" onClick={()=>setPopup({id:r.id,kind:'versions'})}>Version history ({r.versions.length})</button>}
      <button type="button" className="popup-toggle is-centered" aria-haspopup="dialog" onClick={()=>setPopup({id:r.id,kind:'identity'})}>Identity settings</button>
      {popup?.id===r.id&&popup.kind==='identity'&&<Popup title={r.name+' · identity settings and history'} onClose={()=>setPopup(null)}>
        {r.description&&<p>{r.description}</p>}
        <label>Share physical identity with<select disabled={busy||!!work} value={r.identity_source??''} onChange={e=>void act('Saving shared identity','/asset-list/'+r.id+'/update',{identitySource:e.target.value||null})}><option value="">Own identity</option>{rows.filter(x=>x.id!==r.id&&x.kind===r.kind&&!x.identity_source).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
        {!!earlier.length&&<button type="button" aria-haspopup="dialog" onClick={()=>setPopup({id:r.id,kind:'older'})}>Older or invalid candidates ({earlier.length})</button>}
      </Popup>}
        {popup?.id===r.id&&popup.kind==='older'&&<Popup title={r.name+' · older or invalid candidates'} onClose={()=>setPopup(null)}>{earlier.map(c=>candidateCard(c,false))}</Popup>}
        {popup?.id===r.id&&popup.kind==='review'&&<Popup title={r.name+' · review draft'} onClose={()=>setPopup(null)}><div className="pending-candidates">{pending.map(c=>candidateCard(c,true))}</div></Popup>}
        {popup?.id===r.id&&popup.kind==='versions'&&<Popup title={r.name+' · version history'} onClose={()=>setPopup(null)}><div className="version-history">{(r.versions??[]).map(v=><div className="version-item" key={v.version}><ArtworkThumbnail frame={{key:v.asset_id,src:media(v.asset_id),title:r.name+' reference version '+v.version,note:'Saved reference version',alpha:false}}/><small>v{v.version} · seed {v.metadata.seed}</small><button type="button" disabled={busy||!!work||!!owner||r.chosen_asset_id===v.asset_id&&!r.referenceStale} onClick={()=>void act('Restoring approved reference','/asset-list/'+r.id+'/approve',{resultId:v.asset_id,confirmCurrentIdentity:r.referenceStale===true})}>{r.referenceStale?'Confirm this version matches the current identity':'Restore this reference'}</button></div>)}</div></Popup>}
    </article>;
  })}</div>
  {asking&&<ReferenceInspectDialog projectId={projectId} requirementIds={[asking.id]} corrections={asking.corrections} onCancel={()=>setAsking(null)}
    onGenerate={inspectionId=>{setAsking(null);void act('Generating reference','/projects/'+projectId+'/imagegen/batch',{inspectionId,confirm:true});}}/>}
 </section>;
}
