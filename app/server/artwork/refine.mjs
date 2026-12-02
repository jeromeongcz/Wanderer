import { spawn } from 'node:child_process';
import { CreativeError } from '../creative/providers.mjs';
import { removeBackground } from '../imagegen/matte.mjs';
import { validatePng } from '../imagegen/png.mjs';
const err=message=>new CreativeError(422,message,'artwork-refinement');
const n=(v,min,max,field)=>{
  if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw err('Invalid '+field+'.');return v;
};
export function refinementInput(body){
  if(!body||typeof body!=='object')throw err('Choose artwork controls.');
  let crop=null;
  if(body.crop){
    const a=body.crop;
    crop={x:n(a.x,0,.99,'crop X'),y:n(a.y,0,.99,'crop Y'),width:n(a.width,.01,1,'crop width'),height:n(a.height,.01,1,'crop height')};
    if(crop.x+crop.width>1||crop.y+crop.height>1)throw err('Crop must fit within the image.');
  }
  const size=body.size==null?null:n(body.size,128,2048,'output long edge');
  if(size!==null&&!Number.isSafeInteger(size))throw err('Use a whole pixel length.');
  return {crop,size,brightness:n(body.brightness??1,.1,2,'brightness'),contrast:n(body.contrast??1,.1,3,'contrast'),
    saturation:n(body.saturation??1,0,3,'saturation'),matte:body.matte===true};
}
export async function refineImage(path,params,signal){
  const vf=['format=rgba'];
  if(params.crop){
    const c=params.crop;
    vf.push(`crop=w=max(1\\,floor(iw*${c.width})):h=max(1\\,floor(ih*${c.height})):x=floor(iw*${c.x}):y=floor(ih*${c.y}):exact=1`);
  }
  if(params.size){
    const d=params.size;
    vf.push(`scale=w=if(gte(iw\\,ih)\\,${d}\\,-1):h=if(gte(iw\\,ih)\\,-1\\,${d}):flags=lanczos`);
  }else vf.push("scale=w='min(iw,2048)':h='min(ih,2048)':force_original_aspect_ratio=decrease:flags=lanczos");
  // RGB curves preserve transparency. Saturation uses a grayscale interpolation.
  if(params.brightness!==1||params.contrast!==1||params.saturation!==1){
    const c=params.contrast,v=params.brightness;
    const low=Math.max(0,Math.min(1,(1-c)*.5+(v-1)*.45)),high=Math.max(0,Math.min(1,(1+c)*.5+(v-1)*.45));
    const inside=(c)=>`clip((val-${c})*${params.saturation}+${c}\\,0\\,255)`;
    const gray='(.2126*r(X,Y)+.7152*g(X,Y)+.0722*b(X,Y))';
    // 'geq' evaluates RGB planes and copies the existing alpha plane unchanged.
    const expr=(k)=>`clip(${low*255}+(${high-low})*${inside(gray).replace('val',k+'(X,Y)')}\\,0\\,255)`;
    vf.push(`format=gbrap,geq=r='${expr('r')}':g='${expr('g')}':b='${expr('b')}':a='alpha(X,Y)',format=rgba`);
  }
  const args=['-nostdin','-hide_banner','-loglevel','error','-max_alloc','160000000','-protocol_whitelist','file,pipe',
    '-threads','1','-max_pixels','16777216','-i',path,'-map','0:v:0','-frames:v','1','-filter_threads','1','-vf',vf.join(','),
    '-c:v','png','-threads','1','-f','image2pipe','pipe:1'];
  const bytes=await new Promise((res,rej)=>{
    const child=spawn(process.env.HYPERFRAMES_FFMPEG_PATH||'ffmpeg',args,{stdio:['ignore','pipe','pipe'],signal:AbortSignal.any([signal,AbortSignal.timeout(30_000)])});
    let size=0;const chunks=[];
    child.stdout.on('data',part=>{size+=part.length;if(size>32_000_000)child.kill();else chunks.push(part);});
    child.stderr.resume();
    child.once('error',e=>rej(err(e.code==='ENOENT'?'Install FFmpeg to refine images locally.':'Local image processing was interrupted.')));
    child.once('close',code=>code===0&&size>0&&size<=32_000_000?res(Buffer.concat(chunks)):rej(err('FFmpeg could not refine the selected image. Check crop bounds and image format.')));
  });
  validatePng(bytes);
  if(!params.matte)return bytes;
  // Convert an opaque RGBA intermediate to RGB before using the existing plain-backdrop matte.
  try{return removeBackground(bytes).png;}
  catch(e){throw err(e.message||'This background cannot be separated locally.');}
}
