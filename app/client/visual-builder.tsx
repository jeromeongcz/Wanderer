import { useEffect, useRef, useState } from 'react';
import { request } from './api.ts';
import { Progress } from './progress.tsx';
import { blendModes, draftLayer, emptyVisualComposition, frameSize, layerKinds, renderComposition } from '../shared/visual-production.ts';
import type { Composition, CompositionRecord, Layer, LayerKind, VisualAnalysis } from '../shared/visual-production.ts';
import type { Asset, LibraryEntry, Project, Scene } from '../shared/model.ts';

const keys=['x','y','width','height','scale','rotation','anchorX','anchorY','opacity','depth','shadow','lighting'] as const;
const labels=['Position X','Position Y','Width','Height','Scale','Rotation','Anchor X','Anchor Y','Opacity','Depth','Shadow','Brightness'];
const limits=[[-2,3],[-2,3],[.01,4],[.01,4],[.05,5],[-360,360],[0,1],[0,1],[0,1],[-1,1],[0,1],[.1,3]];
const imgPath=(id:string)=>'/api/assets/'+encodeURIComponent(id);
const roleKind=(role:string):LayerKind=>role==='Foreground layer'?'Foreground':layerKinds.find(k=>k===role)??'Object';
const failText=(e:unknown)=>e instanceof Error?e.message:'Visual operation failed.';
export function VisualBuilder({scene,shot,project,asset,library,analysis,visible,review,refresh,open,continueToMotion,addRequest}:{
  scene:Scene;shot:string;project:Project;asset?:Asset;library:LibraryEntry[];analysis:VisualAnalysis|null;visible:boolean;review:boolean;
  refresh:()=>void;open:()=>void;continueToMotion:()=>void;addRequest?:{id:string;nonce:number};
}){
  const [saved,setSaved]=useState<CompositionRecord|null>(null),[doc,setDoc]=useState<Composition>(emptyVisualComposition);
  const [past,setPast]=useState<Composition[]>([]),[future,setFuture]=useState<Composition[]>([]);
  const [selected,setSelected]=useState(''),[pending,setPending]=useState(''),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [snap,setSnap]=useState(true),[auto,setAuto]=useState(false),[confirmed,setConfirmed]=useState(false),[remove,setRemove]=useState(false);
  const [oldView,setOldView]=useState<Composition|null>(null),[loading,setLoading]=useState(false),[decoded,setDecoded]=useState(0);
  const imageCache=useRef(new Map<string,HTMLImageElement>()),canvas=useRef<HTMLCanvasElement>(null);
  const dragging=useRef<{id:string;x:number;y:number;base:Composition;trigger:HTMLCanvasElement}|null>(null);
  const layer=doc.layers.find(l=>l.id===selected);
  const dirty=JSON.stringify(doc)!==JSON.stringify(saved?.doc??emptyVisualComposition);
  const root='/scenes/'+scene.id+'/visual-composition';
  const titleAsset=library.filter(x=>x.approved!=null&&x.mime.startsWith('image/')&&!analysis?.library[x.id]?.archived&&(!analysis?.library[x.id]?.projectId||analysis.library[x.id]?.projectId===project.id));
  const [w,h]=frameSize(project.format);
  const wire=useRef(false),applied=useRef(0);
  async function load(initial=false){
    if(initial)setPending('Loading composition');
    try{
      const value=await request<CompositionRecord>(root+'?shot='+encodeURIComponent(shot));
      setSaved(value);if(initial)setDoc(value.doc);
    }catch(e){setError(failText(e));}
    finally{if(initial)setPending('');}
  }
  useEffect(()=>{if(visible&&!saved&&!wire.current){wire.current=true;void load(true).finally(()=>{wire.current=false;});}},[visible]);
  useEffect(()=>{if(visible&&review&&saved&&!dirty&&!wire.current){wire.current=true;void load().finally(()=>{wire.current=false;});}},[visible,review]);
  const active=oldView??doc, imageKey=[...new Set(active.layers.filter(x=>x.visible).map(l=>l.assetId))].join(',');
  useEffect(()=>{
    if(!visible)return;
    const ids=imageKey?imageKey.split(','):[];
    // Retain only the decoded artwork used by this canvas; images keep full source size on disk.
    for(const id of imageCache.current.keys())if(!ids.includes(id))imageCache.current.delete(id);
    let live=true;
    const missing=ids.filter(id=>!imageCache.current.has(id));if(!missing.length){setLoading(false);return;}
    setLoading(true);
    Promise.all(missing.map(id=>new Promise<void>((ok,fail)=>{
      const img=new Image();img.onload=()=>{if(live)imageCache.current.set(id,img);ok();};img.onerror=()=>fail(Error('A layer image could not be loaded.'));img.src=imgPath(id);
    }))).catch(e=>{if(live)setError(failText(e));}).finally(()=>{if(live){setLoading(false);setDecoded(n=>n+1);}});
    return()=>{live=false;};
  },[imageKey,visible]);
  useEffect(()=>{
    if(!visible)return;
    const ctx=canvas.current?.getContext('2d');
    if(ctx)renderComposition(ctx,active,imageCache.current,w,h);
  },[active,decoded,visible,w,h]);
  function edit(next:Composition){
    setPast(v=>[...v.slice(-29),doc]);setFuture([]);setDoc(next);setConfirmed(false);setOldView(null);setMessage('');
  }
  const patch=(value:Partial<Layer>,key=selected)=>edit({layers:doc.layers.map(l=>l.id===key?{...l,...value}:l)});
  function append(id:string,kind:LayerKind,l?:LibraryEntry){
    if(doc.layers.length>=32){setError('A composition can contain up to 32 layers.');return;}
    const created=draftLayer(id,l?.title??asset?.name??'Scene picture',kind,l?.id??null,l?analysis?.library[l.id]?.identityId??null:null);
    edit({layers:[...doc.layers,created]});setSelected(created.id);
  }
  useEffect(()=>{
    if(!visible||review||!saved||!addRequest||addRequest.nonce===applied.current)return;
    const item=titleAsset.find(l=>l.id===addRequest.id);
    if(item){applied.current=addRequest.nonce;append(item.asset_id,roleKind(item.role),item);}
  },[visible,review,saved,addRequest]);
  function move(delta:number){
    const i=doc.layers.findIndex(l=>l.id===selected),j=i+delta;
    if(i<0||j<0||j>=doc.layers.length)return;
    const ordered=[...doc.layers];[ordered[i],ordered[j]]=[ordered[j]!,ordered[i]!];edit({layers:ordered});
  }
  async function action(op:string,more:Record<string,unknown>={}){
    if(pending||!saved)return;
    setPending(op==='approve'?'Validating and approving artwork':op==='seed'?'Preparing scene layers':'Saving composition version');setError('');
    try{
      const value=await request<CompositionRecord>(root,{shot,version:saved.version,op,...more});
      setSaved(value);setDoc(value.doc);setConfirmed(false);
      setMessage(op==='approve'?'Artwork approved for this version.':op==='restore'?'Restored as a new draft version.':'Composition saved.');
      refresh();
    }catch(e){setError(failText(e));}
    finally{setPending('');}
  }
  useEffect(()=>{
    if(!auto||!dirty||pending||dragging.current||!visible||review||!saved)return;
    const tid=setTimeout(()=>void action('save',{doc}),1200);
    return()=>clearTimeout(tid);
  },[auto,dirty,doc,pending,visible,review,saved]);
  function framePointer(e:React.PointerEvent<HTMLCanvasElement>){
    const rect=e.currentTarget.getBoundingClientRect();
    return {x:(e.clientX-rect.left)/rect.width,y:(e.clientY-rect.top)/rect.height};
  }
  return <section className="panel form v2-builder" aria-label={review?'Visual review':'Layered Scene Builder'}>
    <div className="line"><div><h2>{review?'Artwork review and approval':'Scene Builder'}</h2>
      <small>{shot==='scene'?'Whole scene':'Selected shot'} · {saved?.version?'Version '+saved.version:'Not saved'} · {dirty?'Unsaved':saved&&saved.version>0&&saved.approvedVersion===saved.version&&!saved.stale?'Approved':'Draft'}</small></div>
      {review?<button type="button" onClick={open}>Return to Scene Builder</button>:<button type="button" disabled={!saved||!!saved.version||!!pending} onClick={()=>void action('seed')}>Start from current scene</button>}</div>
    {error&&<p className="error" role="alert">{error} <button type="button" disabled={dirty||!!pending} onClick={()=>void load(true)}>Reload saved version</button></p>}
    {message&&<p role="status">{message}</p>}
    {(pending||loading)&&<Progress label={pending||'Loading layer artwork'}/>}
    <div className={review?'v2-canvas-review':'v2-scene-grid'}>
      {!review&&<details open className="soft-details"><summary>Layers · {doc.layers.length}</summary>
        <div className="form">
          {asset?.mime.startsWith('image/')&&<button type="button" onClick={()=>append(asset.id,'Background')}>Add scene picture</button>}
          <label>Add approved asset<select value="" onChange={e=>{const x=titleAsset.find(v=>v.id===e.target.value);if(x)append(x.asset_id,roleKind(x.role),x);}}>
            <option disabled value="">Choose a library image</option>{titleAsset.map(x=><option key={x.id} value={x.id}>{x.title} · {x.role}</option>)}</select></label>
          {doc.layers.slice().reverse().map(l=><button key={l.id} type="button" aria-pressed={selected===l.id} onClick={()=>{setSelected(l.id);setRemove(false);}}>
            {l.title}{!l.visible?' · hidden':''}{l.locked?' · locked':''}</button>)}
        </div></details>}
      <div className="v2-canvas-wrap"><canvas ref={canvas} width={w} height={h} aria-label="Layered composition preview" className={review?'':'edit'}
        onPointerDown={e=>{
          if(review||oldView)return;
          const p=framePointer(e);
          const hit=[...doc.layers].reverse().find(l=>l.visible&&Math.abs(p.x-l.x)<l.width*l.scale/2&&Math.abs(p.y-l.y)<l.height*l.scale/2);
          const target=layer&&!layer.locked&&e.altKey?layer:hit;
          if(!target)return;setSelected(target.id);if(target.locked)return;
          e.currentTarget.setPointerCapture(e.pointerId);dragging.current={id:target.id,x:p.x-target.x,y:p.y-target.y,base:doc,trigger:e.currentTarget};
        }} onPointerMove={e=>{
          const d=dragging.current;if(!d)return;
          const p=framePointer(e),round=(v:number)=>snap?Math.round(v*100)/100:v;
          setDoc({layers:d.base.layers.map(l=>l.id===d.id?{...l,x:round(p.x-d.x),y:round(p.y-d.y)}:l)});setConfirmed(false);
        }} onPointerUp={()=>{const d=dragging.current;if(d){setPast(x=>[...x.slice(-29),d.base]);setFuture([]);dragging.current=null;}}}
        onPointerCancel={()=>{if(dragging.current)setDoc(dragging.current.base);dragging.current=null;}}/>
        <small>{review?'Check the visible composition, proportions and continuity by eye.':'Drag a visible layer, or use the labelled numeric controls. Dragging moves the top layer under the pointer.'}</small>
      </div>
      {!review&&<details open className="soft-details"><summary>Layer properties</summary>
        {!layer?<p className="muted">Add or select a layer.</p>:<div className="form">
          <button type="button" onClick={()=>patch({locked:!layer.locked})}>{layer.locked?'Unlock layer':'Lock layer'}</button>
          <fieldset disabled={layer.locked} className="form">
            <label>Layer name<input value={layer.title} maxLength={100} onChange={e=>patch({title:e.target.value})}/></label>
            <label>Layer category<select value={layer.kind} onChange={e=>patch({kind:e.target.value as LayerKind})}>{layerKinds.map(k=><option key={k}>{k}</option>)}</select></label>
            <label>Visual identity<select value={layer.identityId??''} onChange={e=>patch({identityId:e.target.value||null})}>
              <option value="">No identity</option>{analysis?.identities.map(i=><option key={i.id} value={i.id}>{i.name} · {i.kind}</option>)}</select></label>
            <label>Blend<select value={layer.blend} onChange={e=>patch({blend:e.target.value as Layer['blend']})}>{blendModes.map(k=><option key={k}>{k}</option>)}</select></label>
            <label>Mask<select value={layer.mask} onChange={e=>patch({mask:e.target.value as Layer['mask']})}><option value="none">None</option><option value="ellipse">Ellipse</option></select></label>
            <label>Group name<input value={layer.group} maxLength={40} onChange={e=>patch({group:e.target.value})}/></label>
            <label>Animation capability<select value={layer.capability} onChange={e=>patch({capability:e.target.value as Layer['capability']})}><option value="flat">Flat image</option><option value="layer">Independent layer</option></select></label>
            <label>Rig or segmentation note<input value={layer.rig} maxLength={400} onChange={e=>patch({rig:e.target.value})}/></label>
            <label className="checkline"><input type="checkbox" checked={layer.visible} onChange={e=>patch({visible:e.target.checked})}/> Visible</label>
            <div className="v2-values">{keys.map((key,i)=><label key={key}>{labels[i]}<input type="number" step={key==='rotation'?1:.01} min={limits[i]?.[0]} max={limits[i]?.[1]} value={layer[key]}
              onChange={e=>{const v=Number(e.target.value);if(e.target.value&&Number.isFinite(v))patch({[key]:v});}}/></label>)}</div>
            <label className="checkline"><input type="checkbox" checked={!!layer.crop} onChange={e=>patch({crop:e.target.checked?{x:.1,y:.1,width:.8,height:.8}:null})}/> Crop image</label>
            {layer.crop&&<div className="v2-values">{(['x','y','width','height'] as const).map(k=><label key={k}>Crop {k}<input type="number" min={0} max={1} step=".01" value={layer.crop?.[k]} onChange={e=>{if(layer.crop&&e.target.value)patch({crop:{...layer.crop,[k]:Number(e.target.value)}});}}/></label>)}</div>}
            <div className="inline"><button type="button" onClick={()=>move(1)}>Forward</button><button type="button" onClick={()=>move(-1)}>Back</button>
              <button type="button" onClick={()=>move(doc.layers.length-1-doc.layers.indexOf(layer))}>Bring to front</button><button type="button" onClick={()=>move(-doc.layers.indexOf(layer))}>Send to back</button>
              <button type="button" onClick={()=>patch({x:.5,y:.5})}>Align center</button>
              <button type="button" disabled={doc.layers.length>=32} onClick={()=>{const copy={...layer,id:crypto.randomUUID(),title:layer.title.slice(0,92)+' (copy)'};edit({layers:[...doc.layers,copy]});setSelected(copy.id);}}>Duplicate layer</button>
              <button type="button" onClick={()=>setRemove(true)}>Remove layer</button></div>
            {remove&&<div className="inline"><small>Remove this layer? The source image stays in the library.</small><button type="button" onClick={()=>{edit({layers:doc.layers.filter(l=>l.id!==selected)});setRemove(false);}}>Confirm removal</button><button type="button" onClick={()=>setRemove(false)}>Keep layer</button></div>}
          </fieldset>
        </div>}
      </details>}
    </div>
    {!review&&<div className="inline">
      <button type="button" disabled={!past.length} onClick={()=>{const prev=past.at(-1)!;setPast(past.slice(0,-1));setFuture([doc,...future]);setDoc(prev);}}>Undo</button>
      <button type="button" disabled={!future.length} onClick={()=>{setPast([...past,doc]);setDoc(future[0]!);setFuture(future.slice(1));}}>Redo</button>
      <label className="checkline"><input type="checkbox" checked={snap} onChange={e=>setSnap(e.target.checked)}/> Snap positions</label>
      <label className="checkline"><input type="checkbox" checked={auto} onChange={e=>setAuto(e.target.checked)}/> Autosave</label>
      <button type="button" disabled={!dirty||!saved||!!pending} onClick={()=>void action('save',{doc})}>Save composition</button>
      <button type="button" disabled={!dirty||!!pending} onClick={()=>edit(saved?.doc??emptyVisualComposition)}>Reset to saved</button>
    </div>}
    {saved&&<details className="soft-details"><summary>Composition version history</summary>
      {saved.history.map(v=><div className="inline" key={v.version}><span>Version {v.version}{v.approved?' · approved':''}</span>
        <button type="button" disabled={!!pending||v.version===saved.version} onClick={async()=>{setPending('Loading saved composition');try{const result=await request<{doc:Composition}>(root+'?shot='+encodeURIComponent(shot)+'&version='+v.version);setOldView(result.doc);}catch(e){setError(failText(e));}finally{setPending('');}}}>Preview version {v.version}</button>
        <button type="button" disabled={dirty||!!pending||v.version===saved.version} onClick={()=>void action('restore',{restoreVersion:v.version})}>Restore as new version</button></div>)}
      {oldView&&<button type="button" onClick={()=>setOldView(null)}>Return to current version</button>}
    </details>}
    {review&&saved&&<>
      <ul>{saved.issues.map((x,i)=><li key={i}><strong>{x.severity}:</strong> {x.text}</li>)}</ul>
      {saved.stale&&<p className="error">Relevant composition or asset dependencies changed. Review it again.</p>}
      <label className="checkline"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/> I reviewed the artwork and its visual consistency</label>
      <div className="inline"><button type="button" className="primary" disabled={!saved.version||dirty||!!oldView||!!pending||!confirmed||saved.issues.some(x=>x.severity==='Blocking')} onClick={()=>void action('approve',{confirm:true})}>{shot==='scene'?'Approve scene artwork':'Approve shot artwork'}</button>
        <button type="button" disabled={!saved.version||dirty||saved.approvedVersion!==saved.version||saved.stale} onClick={continueToMotion}>Continue to Animation</button></div>
    </>}
  </section>;
}
