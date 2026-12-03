import {useEffect,useRef,useState} from 'react';
import type {PointerEvent} from 'react';

type Point=[number,number];
export type EraserStroke={radius:number;points:Point[]};

/** Edits only the alpha mask of a saved image. Coordinates stay normalized as the preview resizes. */
export function CutoutEraser({src,onClose,onSave}:{src:string;onClose:()=>void;onSave:(strokes:EraserStroke[])=>void}){
  const dialog=useRef<HTMLDialogElement>(null),canvas=useRef<HTMLCanvasElement>(null),source=useRef<HTMLImageElement|null>(null);
  const strokes=useRef<EraserStroke[]>([]),painting=useRef<number|null>(null);
  const [loaded,setLoaded]=useState(false),[error,setError]=useState(''),[size,setSize]=useState(3),[revision,setRevision]=useState(0);
  useEffect(()=>{const el=dialog.current;el?.showModal();return()=>el?.close();},[]);
  function paint(ctx:CanvasRenderingContext2D,stroke:EraserStroke){
    const {width:w,height:h}=ctx.canvas,r=stroke.radius*Math.min(w,h);
    ctx.globalCompositeOperation='destination-out';ctx.lineCap='round';ctx.lineJoin='round';ctx.lineWidth=r*2;
    const first=stroke.points[0];if(!first)return;
    ctx.beginPath();ctx.arc(first[0]*w,first[1]*h,r,0,2*Math.PI);ctx.fill();
    if(stroke.points.length>1){
      ctx.beginPath();ctx.moveTo(first[0]*w,first[1]*h);
      for(const [x,y] of stroke.points.slice(1))ctx.lineTo(x*w,y*h);ctx.stroke();
    }
    ctx.globalCompositeOperation='source-over';
  }
  function redraw(){
    const ctx=canvas.current?.getContext('2d'),img=source.current;
    if(!ctx||!img)return;
    const {width:w,height:h}=ctx.canvas;
    ctx.clearRect(0,0,w,h);ctx.drawImage(img,0,0,w,h);
    for(const stroke of strokes.current)paint(ctx,stroke);
  }
  useEffect(()=>{
    const img=new Image();let active=true;
    img.onload=()=>{if(!active||!canvas.current)return;source.current=img;const scale=Math.min(1,960/Math.max(img.width,img.height));
      canvas.current.width=Math.round(img.width*scale);canvas.current.height=Math.round(img.height*scale);redraw();setLoaded(true);};
    img.onerror=()=>{if(active)setError('Could not open this cutout.');};img.src=src;
    return()=>{active=false;};
  },[src]);
  const point=(e:PointerEvent<HTMLCanvasElement>):Point=>{
    const r=e.currentTarget.getBoundingClientRect(),bound=(n:number)=>Math.round(Math.max(0,Math.min(1,n))*10000)/10000;
    return [bound((e.clientX-r.left)/r.width),bound((e.clientY-r.top)/r.height)];
  };
  const count=()=>strokes.current.reduce((n,s)=>n+s.points.length,0);
  return <dialog ref={dialog} className="ai-confirm cutout-eraser" aria-labelledby="cutout-eraser-title" onCancel={e=>{e.preventDefault();onClose();}}>
    <div className="dialog-title"><h2 id="cutout-eraser-title">Erase leftover background</h2></div>
    <p className="muted">Brush over the patches you want transparent. The checkerboard shows what will disappear. Saving makes a draft, not a replacement.</p>
    {error&&<p role="alert">{error}</p>}
    {!loaded&&!error&&<p role="status">Loading cutout…</p>}
    <div className="cutout-eraser-preview" hidden={!loaded}>
      <canvas ref={canvas} aria-label="Cutout eraser canvas" className="checker"
        onPointerDown={e=>{if(!loaded||painting.current!==null||e.button!==0)return;if(strokes.current.length>=40||count()>=320){setError('Save this draft before making more strokes.');return;}
          painting.current=e.pointerId;e.currentTarget.setPointerCapture(e.pointerId);strokes.current.push({radius:size/100,points:[point(e)]});redraw();setRevision(x=>x+1);}}
        onPointerMove={e=>{if(painting.current!==e.pointerId||count()>=320)return;const stroke=strokes.current.at(-1);if(!stroke)return;
          const p=point(e),last=stroke.points.at(-1)!;if(Math.hypot(p[0]-last[0],p[1]-last[1])<.006)return;
          stroke.points.push(p);const ctx=canvas.current?.getContext('2d');if(ctx)paint(ctx,{radius:stroke.radius,points:[last,p]});}}
        onPointerUp={()=>{painting.current=null;}} onPointerCancel={()=>{painting.current=null;}} onLostPointerCapture={()=>{painting.current=null;}}/>
    </div>
    <div className="cutout-eraser-tools">
      <label>Brush size <input type="range" min="0.5" max="8" step="0.5" value={size} onChange={e=>setSize(+e.target.value)}/></label>
      <button type="button" disabled={!revision||!strokes.current.length} onClick={()=>{strokes.current.pop();setError('');redraw();setRevision(x=>x+1);}}>Undo</button>
    </div>
    <div className="inline ai-confirm-actions"><button autoFocus type="button" onClick={onClose}>Cancel</button>
      <button type="button" className="primary" disabled={!loaded||!strokes.current.length} onClick={()=>onSave(strokes.current)}>Save as draft</button></div>
  </dialog>;
}
