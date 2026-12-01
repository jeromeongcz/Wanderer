// Deterministic CPU raster plates. No SVG, network, provider or image API.
import { deflateSync, crc32 } from 'node:zlib';
import { parentPort, workerData } from 'node:worker_threads';

const clamp = (x,lo=0,hi=1)=>Math.min(hi,Math.max(lo,x));
const blend=(a,b,q)=>a+(b-a)*q;
function pngChunk(name,data){
  const type=Buffer.from(name), raw=Buffer.concat([type,data]), head=Buffer.alloc(4),tail=Buffer.alloc(4);
  head.writeUInt32BE(data.length);tail.writeUInt32BE(crc32(raw));
  return Buffer.concat([head,raw,tail]);
}
export const presets=['Moonlit Ridge','Mist on the River','Foreground Foliage'];
export function raster({preset,width,height,seed}){
  if(!presets.includes(preset)||![width,height].every(n=>Number.isInteger(n)&&n>=64&&n<=1440)||!Number.isSafeInteger(seed))
    throw new Error('Invalid raster configuration');
  const fog=preset==='Mist on the River',leaf=preset==='Foreground Foliage',raw=Buffer.alloc((width*4+1)*height);
  const moonX=.71,moonY=.27;
  // A periodic, seeded ridge function sampled by every row, not by frame.
  const phase=(seed%471)/75;
  const horizon=(x,scale,shift)=>shift+Math.sin(x*7*scale+phase)*(.08/scale)+Math.sin(x*24+scale+phase)*.019+Math.cos(x*51)*.012;
  const palette=fog?[[12,28,40],[63,111,114],[105,139,128]]:[[9,14,40],[67,73,105],[142,111,111]];
  for(let y=0;y<height;y++){
    const v=y/(height-1),offset=(width*4+1)*y+1;
    for(let x=0;x<width;x++){
      const u=x/(width-1),where=offset+x*4,dx=(u-moonX)*width/height,dy=v-moonY,d=Math.hypot(dx,dy);
      const hash=(Math.imul(x+seed,0x1f9bef)^Math.imul(y+seed,0x45d9f3b))>>>0;
      const grain=((hash^(hash>>>11))&255)/255-.5;
      let alpha=1, rgb=palette[0].map((a,i)=>blend(a,palette[1][i],clamp(v*1.56)));
      const haze=clamp(1-d/.43)**3*.30 + (1+Math.sin(v*36+Math.sin(u*11+phase)*1.6))*.024;
      rgb=rgb.map((k,i)=>blend(k,palette[2][i],haze));
      const moon=1-clamp((d-.073)*height*.92);
      if(moon>0)rgb=rgb.map((k,i)=>blend(k,[225,220,195][i]+grain*12,moon*.94));
      for(let layer=0;layer<4;layer++){
        const h=horizon(u,1+layer*.34,(fog?.53:.55)+.062*layer);
        const fill=clamp((v-h)*height);
        const tint=(fog?[[69,103,102],[47,84,88],[33,65,76],[9,36,52]]:[[69,72,97],[49,55,83],[28,34,64],[12,20,43]])[layer];
        if(fill>0)rgb=rgb.map((k,i)=>blend(k,tint[i]+clamp(v-h)*9+grain*5,fill));
      }
      if(fog&&v>.67){
        const water=clamp((v-.67)*32);
        const ripple=.5+.5*Math.sin(y*.53+Math.sin(u*23+phase)*1.4+v*30);
        const reflect=Math.exp(-Math.abs(u-.71)/(v*.19-.08));
        rgb=rgb.map((k,i)=>blend(k,[13,45,59][i]+reflect*ripple*[63,83,69][i]+grain*4,water));
      }
      const vignette=1-clamp((u-.52)**2+(v-.41)**2)*.61;
      if(leaf){
        const stem=u<.5?u:1-u;
        const canopy=Math.max(0,.5-stem*3.5);
        const bend=.5+.5*Math.sin(v*31+Math.sin(u*7+phase)*4.8);
        alpha=clamp((canopy-(1-bend)*.35-.035)*6);
        rgb=[9+grain*4,20+7*bend,26+3*bend];
      }
      for(let i=0;i<3;i++)raw[where+i]=Math.round(clamp((rgb[i]+grain*3)*vignette,0,255));
      raw[where+3]=Math.round(alpha*255);
    }
  }
  const hdr=Buffer.alloc(13);hdr.writeUInt32BE(width);hdr.writeUInt32BE(height,4);hdr[8]=8;hdr[9]=6;
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),pngChunk('IHDR',hdr),
    pngChunk('IDAT',deflateSync(raw,{level:6})),pngChunk('IEND',Buffer.alloc(0))]);
}
if(parentPort){
  const bytes=raster(workerData);
  parentPort.postMessage(bytes);
}
