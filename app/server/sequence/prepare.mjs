import {decodePng,encodePng} from '../imagegen/matte.mjs';
import {validatePng,ImageError} from '../imagegen/png.mjs';

/** Compute a normalized alpha crop without replacing original RGB pixels or anti-aliased edges. */
export function describeFrame(bytes,alpha){
  const info=validatePng(bytes);
  const {width:w,height:h}=info;
  if(!alpha)return {w,h,x:0,y:0,width:w,height:h};
  const {rgba}=decodePng(bytes);
  let x0=w,y0=h,x1=-1,y1=-1,solid=0,empty=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const a=rgba[(y*w+x)*4+3];
    if(a<16)empty++;
    if(a<96)continue;
    solid++;x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);
  }
  if(solid<w*h*.012||empty<w*h*.02)throw new ImageError('A transparent frame needs a visible subject and empty space. Try a better isolated candidate.');
  const pad=Math.round(Math.min(w,h)*.014);
  const x=Math.max(0,x0-pad),y=Math.max(0,y0-pad);
  return {w,h,x,y,width:Math.min(w,x1+pad+1)-x,height:Math.min(h,y1+pad+1)-y};
}

/** Apply the foreground mask returned by a locally installed subject model. */
export function compositeMask(original,mask){
  const image=decodePng(original), matte=decodePng(mask);
  if(image.width!==matte.width||image.height!==matte.height)throw new ImageError('The model mask did not match the artwork dimensions.');
  for(let i=0;i<image.rgba.length;i+=4)image.rgba[i+3]=Math.round(image.rgba[i+3]*matte.rgba[i]/255);
  return encodePng(image);
}
