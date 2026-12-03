import {decodePng,encodePng} from './matte.mjs';
import {ImageError,validatePng} from './png.mjs';

export function eraseCutout(buffer,strokes){
  if(!Array.isArray(strokes)||!strokes.length||strokes.length>40)throw new ImageError('Draw between 1 and 40 strokes per draft.');
  let points=0;
  for(const stroke of strokes){
    if(!stroke||!['erase','restore',undefined].includes(stroke.mode)||!Number.isFinite(stroke.radius)||stroke.radius<.005||stroke.radius>.08||!Array.isArray(stroke.points)||!stroke.points.length)
      throw new ImageError('Invalid eraser stroke.');
    points+=stroke.points.length;
    if(points>320||stroke.points.some(p=>!Array.isArray(p)||p.length!==2||p.some(v=>!Number.isFinite(v)||v<0||v>1)))throw new ImageError('Invalid or too many eraser points.');
  }
  validatePng(buffer);
  const image=decodePng(buffer),{width:w,height:h,rgba}=image,baseAlpha=new Uint8Array(w*h);
  for(let i=3,p=0;i<rgba.length;i+=4,p++)baseAlpha[p]=rgba[i];
  let budget=24_000_000,changed=0;
  for(const stroke of strokes){
    const r=Math.max(1,stroke.radius*Math.min(w,h)),r2=r*r;
    const dot=(u,v)=>{
      const cx=u*w,cy=v*h,x0=Math.max(0,Math.floor(cx-r)),x1=Math.min(w-1,Math.ceil(cx+r)),y0=Math.max(0,Math.floor(cy-r)),y1=Math.min(h-1,Math.ceil(cy+r));
      budget-=(x1-x0+1)*(y1-y0+1);
      if(budget<0)throw new ImageError('This edit covers too much at once. Save a smaller set of strokes first.');
      for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
        const at=(y*w+x)*4+3;
        if(((x+.5-cx)**2+(y+.5-cy)**2)<=r2){
          if(stroke.mode==='restore'){const alpha=baseAlpha[(at-3)/4];if(rgba[at]!==alpha){rgba[at]=alpha;changed++;}}
          else if(rgba[at]){rgba[at]=0;changed++;}
        }
      }
    };
    let previous=null;
    for(const p of stroke.points){
      if(previous){
        const n=Math.max(1,Math.ceil(Math.hypot((p[0]-previous[0])*w,(p[1]-previous[1])*h)/(r*.5)));
        for(let i=1;i<=n;i++)dot(previous[0]+(p[0]-previous[0])*i/n,previous[1]+(p[1]-previous[1])*i/n);
      }else dot(...p);
      previous=p;
    }
  }
  if(!changed)throw new ImageError('The brush only touched pixels that were already transparent.');
  let visible=0;
  for(let i=3;i<rgba.length;i+=4)if(rgba[i]>=96)visible++;
  if(visible<w*h*.012)throw new ImageError('Too little of the subject remains. Use a smaller erase area.');
  return encodePng(image);
}
