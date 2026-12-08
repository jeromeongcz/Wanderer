import {useEffect,useRef,useState} from 'react';
import type {PointerEvent as ReactPointerEvent} from 'react';
import {X} from 'lucide-react';
import {uploadSequenceFrame} from './api.ts';
import {Progress} from './progress.tsx';
import {drawTextBoxes,maxTextBoxes,newTextBox,parseTextLayer} from '../shared/text-layer.ts';
import type {Rect,TextBox,TextLayer} from '../shared/text-layer.ts';

/** Places exact wording on a saved picture and saves the result as a new, still unapproved version. */
export function TextOverlayDialog({projectId,fingerprint,source,boxes:saved,wording,title,onCancel,onSaved}:{projectId:string;fingerprint:string;source:string;boxes?:TextBox[];wording:string;title:string;onCancel:()=>void;onSaved:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null),canvas=useRef<HTMLCanvasElement>(null),rects=useRef<Rect[]>([]);
  const drag=useRef<{index:number;dx:number;dy:number}|null>(null);
  const [boxes,setBoxes]=useState<TextBox[]>(()=>saved??[newTextBox(wording)]);
  const [selected,setSelected]=useState(0),[image,setImage]=useState<HTMLImageElement|null>(null);
  const [work,setWork]=useState<{done?:number;total?:number}|null>(null),[error,setError]=useState('');
  useEffect(()=>{const el=dialog.current;el?.showModal();return()=>el?.close();},[]);
  useEffect(()=>{
    const picture=new Image();
    picture.onload=()=>setImage(picture);
    picture.onerror=()=>setError('The saved picture could not be loaded. Close and try again.');
    picture.src='/api/assets/'+encodeURIComponent(source);
  },[source]);
  useEffect(()=>{
    const el=canvas.current,context=el?.getContext('2d');
    if(!el||!context||!image)return;
    el.width=image.naturalWidth;el.height=image.naturalHeight;
    context.drawImage(image,0,0);
    rects.current=drawTextBoxes(context,boxes,el.width,el.height);
  },[image,boxes]);

  const edit=(change:Partial<TextBox>)=>setBoxes(list=>list.map((b,i)=>i===selected?{...b,...change}:b));
  const point=(e:ReactPointerEvent<HTMLCanvasElement>)=>{
    const el=e.currentTarget,bounds=el.getBoundingClientRect();
    return {x:(e.clientX-bounds.left)/bounds.width*el.width,y:(e.clientY-bounds.top)/bounds.height*el.height};
  };
  function grab(e:ReactPointerEvent<HTMLCanvasElement>){
    const {x,y}=point(e);
    // The topmost box is drawn last.
    let index=rects.current.length-1;
    while(index>=0){const r=rects.current[index]!;if(x>=r.x&&x<=r.x+r.w&&y>=r.y&&y<=r.y+r.h)break;index--;}
    if(index<0||!!work)return;
    setSelected(index);e.currentTarget.setPointerCapture(e.pointerId);
    drag.current={index,dx:x-rects.current[index]!.x,dy:y-rects.current[index]!.y};
  }
  function move(e:ReactPointerEvent<HTMLCanvasElement>){
    const held=drag.current,el=e.currentTarget;
    if(!held)return;
    const {x,y}=point(e),clamp=(v:number)=>Math.round(Math.max(-.5,Math.min(1,v))*1000)/1000;
    setBoxes(list=>list.map((b,i)=>i===held.index?{...b,x:clamp((x-held.dx)/el.width),y:clamp((y-held.dy)/el.height)}:b));
  }
  async function save(){
    const el=canvas.current;
    if(!el)return;
    setError('');setWork({});
    try{
      const layer:TextLayer=parseTextLayer({source,boxes});
      const blob=await new Promise<Blob|null>(resolve=>el.toBlob(resolve,'image/png'));
      if(!blob)throw new Error('This browser could not create the picture.');
      await uploadSequenceFrame(projectId,fingerprint,new File([blob],'with-text.png',{type:'image/png'}),
        (done,total)=>setWork({done,total}),layer);
      onSaved();
    }catch(e){setError((e as Error).message);setWork(null);}
  }

  const box=boxes[selected]??boxes[0]!;
  const number=(label:string,value:number,min:number,max:number,step:number,apply:(v:number)=>Partial<TextBox>)=>
    <label>{label}<input type="number" min={min} max={max} step={step} value={Math.round(value*10)/10} onChange={e=>{const v=Number(e.target.value);if(e.target.value!==''&&v>=min&&v<=max)edit(apply(v));}}/></label>;
  return <dialog ref={dialog} className="ai-confirm text-overlay" aria-labelledby="text-overlay-title" onCancel={e=>{e.preventDefault();if(!work)onCancel();}}>
    <div className="dialog-title"><h2 id="text-overlay-title">Text on {title}</h2><button className="icon" aria-label="Close" disabled={!!work} onClick={onCancel}><X/></button></div>
    {wording?<p className="ai-confirm-route">The plan requires: “{wording}”</p>:<p className="muted">The plan names no wording for this frame.</p>}
    <canvas ref={canvas} className="text-overlay-canvas" role="img" aria-label="Picture with its text. Drag a text box to move it." onPointerDown={grab} onPointerMove={move} onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}}/>
    {!image&&!error&&<Progress label="Loading the saved picture"/>}
    <fieldset className="form" disabled={!!work}>
      <legend>Text box {selected+1} of {boxes.length}</legend>
      {boxes.length>1&&<label>Edit box<select value={selected} onChange={e=>setSelected(Number(e.target.value))}>{boxes.map((b,i)=><option key={i} value={i}>{i+1}. {b.text.slice(0,40)||'Empty'}</option>)}</select></label>}
      <label>Wording<textarea rows={2} maxLength={500} value={box.text} onChange={e=>edit({text:e.target.value})}/></label>
      <div className="text-overlay-grid">
        {number('From left (%)',box.x*100,-50,100,1,v=>({x:v/100}))}
        {number('From top (%)',box.y*100,-50,100,1,v=>({y:v/100}))}
        {number('Box width (%)',box.width*100,5,150,1,v=>({width:v/100}))}
        {number('Letter height (%)',box.size*100,1,30,.5,v=>({size:v/100}))}
        {number('Tilt (degrees)',box.rotation,-180,180,1,v=>({rotation:v}))}
        <label>Typeface<select value={box.font} onChange={e=>edit({font:e.target.value as TextBox['font']})}><option value="sans">Plain</option><option value="serif">Newsprint</option></select></label>
        <label>Alignment<select value={box.align} onChange={e=>edit({align:e.target.value as TextBox['align']})}><option value="left">Left</option><option value="center">Centre</option><option value="right">Right</option></select></label>
        <label>Letter colour<input type="color" value={box.color} onChange={e=>edit({color:e.target.value})}/></label>
        <label className="inline"><input type="checkbox" checked={box.background!==null} onChange={e=>edit({background:e.target.checked?'#ffffff':null})}/> Solid backing</label>
        {box.background!==null&&<label>Backing colour<input type="color" value={box.background} onChange={e=>edit({background:e.target.value})}/></label>}
      </div>
      <div className="inline">
        <button type="button" disabled={boxes.length>=maxTextBoxes} onClick={()=>{setBoxes([...boxes,newTextBox('',boxes.length)]);setSelected(boxes.length);}}>Add another box</button>
        {boxes.length>1&&<button type="button" onClick={()=>{setBoxes(boxes.filter((_,i)=>i!==selected));setSelected(0);}}>Remove this box</button>}
      </div>
    </fieldset>
    <p className="muted">Text is placed flat, without matching the perspective of the surface. The picture underneath is kept, and the result needs preparing and approval.</p>
    {work&&<Progress label="Saving the picture with its text" done={work.done} total={work.total}/>}
    {error&&<p role="alert" className="error">{error}</p>}
    <div className="inline ai-confirm-actions"><button autoFocus type="button" disabled={!!work} onClick={onCancel}>Cancel</button>
      <button type="button" className="primary" disabled={!image||!!work||boxes.some(b=>!b.text.trim())} onClick={()=>void save()}>Save as new version</button></div>
  </dialog>;
}
