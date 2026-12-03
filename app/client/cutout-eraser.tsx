import {useEffect,useRef,useState} from 'react';
import type {PointerEvent} from 'react';

type Point=[number,number];
export type EraserStroke={radius:number;points:Point[];mode?:'erase'|'restore'};

/** Edits only the alpha mask of a saved image. Coordinates stay normalized as the preview resizes. */
export function CutoutEraser({src,onClose,onSave}:{src:string;onClose:()=>void;onSave:(strokes:EraserStroke[])=>void}){
  const dialog=useRef<HTMLDialogElement>(null),canvas=useRef<HTMLCanvasElement>(null),source=useRef<HTMLImageElement|null>(null),baseline=useRef<ImageData|null>(null);
  const strokes=useRef<EraserStroke[]>([]),redo=useRef<EraserStroke[]>([]),painting=useRef<number|null>(null);
  const [loaded,setLoaded]=useState(false),[error,setError]=useState(''),[size,setSize]=useState(3),[mode,setMode]=useState<'erase'|'restore'>('erase'),[original,setOriginal]=useState(false),[revision,setRevision]=useState(0);
  useEffect(()=>{const el=dialog.current;el?.showModal();return()=>el?.close();},[]);
  function paint(ctx:CanvasRenderingContext2D,stroke:EraserStroke){
    const {width:w,height:h}=ctx.canvas,r=stroke.radius*Math.min(w,h);
    if(stroke.mode==='restore'){
      const base=baseline.current;if(!base)return;
      const pixels=ctx.getImageData(0,0,w,h),points=stroke.points.map(([x,y])=>[x*w,y*h] as Point),first=points[0];if(!first)return;
      const segments=points.slice(1).flatMap((p,i)=>{const a=points[i];return a?[[a,p] as const]:[];});
      const x0=Math.max(0,Math.floor(Math.min(...points.map(p=>p[0]))-r)),x1=Math.min(w-1,Math.ceil(Math.max(...points.map(p=>p[0]))+r));
      const y0=Math.max(0,Math.floor(Math.min(...points.map(p=>p[1]))-r)),y1=Math.min(h-1,Math.ceil(Math.max(...points.map(p=>p[1]))+r));
      for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
        const px=x+.5,py=y+.5,near=segments.length?segments.some(([a,b])=>{const dx=b[0]-a[0],dy=b[1]-a[1],length=dx*dx+dy*dy,t=length?Math.max(0,Math.min(1,((px-a[0])*dx+(py-a[1])*dy)/length)):0;return (px-a[0]-t*dx)**2+(py-a[1]-t*dy)**2<=r*r;}):(px-first[0])**2+(py-first[1])**2<=r*r;
        if(near){const at=(y*w+x)*4;pixels.data.set(base.data.subarray(at,at+4),at);}
      }
      ctx.putImageData(pixels,0,0);return;
    }
    ctx.globalCompositeOperation='destination-out';ctx.lineCap='round';ctx.lineJoin='round';ctx.lineWidth=r*2;
    const first=stroke.points[0];if(!first)return;
    ctx.beginPath();ctx.arc(first[0]*w,first[1]*h,r,0,2*Math.PI);ctx.fill();
    if(stroke.points.length>1){
      ctx.beginPath();ctx.moveTo(first[0]*w,first[1]*h);
      for(const [x,y] of stroke.points.slice(1))ctx.lineTo(x*w,y*h);
      ctx.lineWidth=r*2;
      ctx.stroke();
    }
    ctx.globalCompositeOperation='source-over';
  }
  function redraw(){
    const ctx=canvas.current?.getContext('2d'),img=source.current;
    if(!ctx||!img)return;
    const {width:w,height:h}=ctx.canvas;
    ctx.clearRect(0,0,w,h);ctx.drawImage(img,0,0,w,h);
    if(original)return;
    for(const stroke of strokes.current)paint(ctx,stroke);
  }
  useEffect(()=>{
    const img=new Image();let active=true;
    img.onload=()=>{if(!active||!canvas.current)return;source.current=img;const scale=Math.min(1,960/Math.max(img.width,img.height));
      canvas.current.width=Math.round(img.width*scale);canvas.current.height=Math.round(img.height*scale);redraw();baseline.current=canvas.current.getContext('2d')?.getImageData(0,0,canvas.current.width,canvas.current.height)??null;setLoaded(true);};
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
        onPointerDown={e=>{if(!loaded||original||painting.current!==null||e.button!==0)return;if(strokes.current.length>=40||count()>=320){setError('Save this draft before making more strokes.');return;}
          redo.current=[];painting.current=e.pointerId;e.currentTarget.setPointerCapture(e.pointerId);strokes.current.push({radius:size/100,mode,points:[point(e)]});redraw();setRevision(x=>x+1);}}
        onPointerMove={e=>{if(painting.current!==e.pointerId||count()>=320)return;const stroke=strokes.current.at(-1);if(!stroke)return;
          const p=point(e),last=stroke.points.at(-1)!;if(Math.hypot(p[0]-last[0],p[1]-last[1])<.006)return;
          stroke.points.push(p);const ctx=canvas.current?.getContext('2d');if(ctx)paint(ctx,{radius:stroke.radius,mode:stroke.mode,points:[last,p]});}}
        onPointerUp={()=>{painting.current=null;}} onPointerCancel={()=>{painting.current=null;}} onLostPointerCapture={()=>{painting.current=null;}}/>
    </div>
    <div className="cutout-eraser-tools">
      <div className="segments" role="group" aria-label="Cutout brush mode">
        <button type="button" aria-pressed={mode==='erase'} onClick={()=>setMode('erase')}>Erase</button>
        <button type="button" aria-pressed={mode==='restore'} onClick={()=>setMode('restore')}>Restore pixels</button>
      </div>
      <label>Brush size <input type="range" min="0.5" max="8" step="0.5" value={size} onChange={e=>setSize(+e.target.value)}/></label>
      <button type="button" disabled={!strokes.current.length} onClick={()=>{const stroke=strokes.current.pop();if(stroke)redo.current.push(stroke);setError('');redraw();setRevision(x=>x+1);}}>Undo</button>
      <button type="button" disabled={!redo.current.length} onClick={()=>{const stroke=redo.current.pop();if(stroke)strokes.current.push(stroke);redraw();setRevision(x=>x+1);}}>Redo</button>
      <button type="button" disabled={!strokes.current.length} onClick={()=>{strokes.current=[];redo.current=[];setError('');redraw();setRevision(x=>x+1);}}>Restore all</button>
      <button type="button" onClick={()=>{setOriginal(x=>!x);requestAnimationFrame(redraw);}}>{original?'Show edits':'Compare original'}</button>
    </div>
    <div className="inline ai-confirm-actions"><button autoFocus type="button" onClick={onClose}>Cancel</button>
      <button type="button" className="primary" disabled={!loaded||!strokes.current.length} onClick={()=>onSave(strokes.current)}>Save as draft</button></div>
  </dialog>;
}
