import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { ImageError } from './png.mjs';

/**
 * Model-free background removal for images drawn on a plain backdrop (which is how Wanderer asks for characters and objects).
 * It decodes the PNG, finds the backdrop colour from the image border, removes only the area connected to the border,
 * softens the cut edge, and writes a new RGBA PNG. Nothing is downloaded and nothing leaves this computer.
 */
const samples={0:1,2:3,4:2,6:4};

export function decodePng(buffer){
  let at=8,header=null;const data=[];
  while(at+12<=buffer.length){
    const length=buffer.readUInt32BE(at),type=buffer.toString('latin1',at+4,at+8),body=buffer.subarray(at+8,at+8+length);
    if(type==='IHDR')header={width:body.readUInt32BE(0),height:body.readUInt32BE(4),depth:body[8],color:body[9]};
    else if(type==='IDAT')data.push(body);
    else if(type==='IEND')break;
    at+=12+length;
  }
  if(!header)throw new ImageError('The PNG header is missing.');
  const {width,height,depth,color}=header;
  if(depth!==8||!(color in samples))throw new ImageError('Only 8-bit RGB or RGBA images can have their background removed.');
  const bpp=samples[color],row=width*bpp;
  const raw=inflateSync(Buffer.concat(data));
  const out=Buffer.alloc(row*height);
  for(let y=0;y<height;y++){
    const filter=raw[y*(row+1)],src=y*(row+1)+1,dst=y*row;
    for(let x=0;x<row;x++){
      const v=raw[src+x],a=x>=bpp?out[dst+x-bpp]:0,b=y?out[dst-row+x]:0,c=x>=bpp&&y?out[dst-row+x-bpp]:0;
      let p=0;
      if(filter===1)p=a;else if(filter===2)p=b;else if(filter===3)p=(a+b)>>1;
      else if(filter===4){const q=a+b-c,pa=Math.abs(q-a),pb=Math.abs(q-b),pc=Math.abs(q-c);p=pa<=pb&&pa<=pc?a:pb<=pc?b:c;}
      out[dst+x]=(v+p)&255;
    }
  }
  const rgba=Buffer.alloc(width*height*4);
  for(let i=0;i<width*height;i++){
    const s=i*bpp,d=i*4;
    if(color===0||color===4){rgba[d]=rgba[d+1]=rgba[d+2]=out[s];rgba[d+3]=color===4?out[s+1]:255;}
    else{rgba[d]=out[s];rgba[d+1]=out[s+1];rgba[d+2]=out[s+2];rgba[d+3]=color===6?out[s+3]:255;}
  }
  return {width,height,rgba};
}

export function encodePng({width,height,rgba}){
  const row=width*4,raw=Buffer.alloc((row+1)*height);
  for(let y=0;y<height;y++)rgba.copy(raw,y*(row+1)+1,y*row,(y+1)*row);
  const chunk=(type,body)=>{
    const head=Buffer.alloc(8);head.writeUInt32BE(body.length,0);head.write(type,4,'latin1');
    const tail=Buffer.alloc(4);tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4),body])),0);
    return Buffer.concat([head,body,tail]);
  };
  const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width,0);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=6;
  return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw,{level:6})),chunk('IEND',Buffer.alloc(0))]);
}

const median=values=>{const s=Float64Array.from(values).sort();return s[s.length>>1];};

/** Returns {png,removed} where removed is the fraction of pixels made transparent. Throws ImageError when the backdrop is not plain. */
export function removeBackground(buffer,{tolerance=46}={}){
  const {width,height,rgba}=decodePng(buffer);
  const border=[];
  for(let x=0;x<width;x++){border.push(x,(height-1)*width+x);}
  for(let y=1;y<height-1;y++){border.push(y*width,y*width+width-1);}
  // The backdrop colour is the most common colour on the border. The subject may touch an edge (feet at the bottom),
  // so only a share of the border has to be backdrop, not all of it.
  const bins=new Map();
  for(const i of border){const k=((rgba[i*4]>>4)<<8)|((rgba[i*4+1]>>4)<<4)|(rgba[i*4+2]>>4);bins.set(k,(bins.get(k)??[]).concat(i));}
  const top=[...bins.values()].sort((x,y)=>y.length-x.length)[0];
  const bg=[0,1,2].map(c=>median(top.map(i=>rgba[i*4+c])));
  const dist=i=>Math.hypot(rgba[i*4]-bg[0],rgba[i*4+1]-bg[1],rgba[i*4+2]-bg[2]);
  // Backdrops are often a soft gradient (white at the top, grey at the floor), so a pixel also counts as backdrop when it is a
  // light, nearly colourless pixel that continues smoothly from a pixel already removed. Outlines stop the spread.
  const light=i=>{const r=rgba[i*4],g=rgba[i*4+1],b=rgba[i*4+2],hi=Math.max(r,g,b),lo=Math.min(r,g,b);return hi>=150&&(hi-lo)/hi<=0.12;};
  const isSeed=i=>dist(i)<=tolerance||light(i);
  const plain=border.filter(isSeed).length/border.length;
  if(plain<0.25)throw new ImageError('The background is not plain enough to remove automatically. Generate the image again, or use a background-removal model.');
  const gone=new Uint8Array(width*height),queue=new Int32Array(width*height);let head=0,tail=0;
  for(const i of border)if(!gone[i]&&isSeed(i)){gone[i]=1;queue[tail++]=i;}
  const between=(a,b)=>Math.hypot(rgba[a*4]-rgba[b*4],rgba[a*4+1]-rgba[b*4+1],rgba[a*4+2]-rgba[b*4+2]);
  while(head<tail){
    const i=queue[head++],x=i%width,y=(i-x)/width;
    for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
      const nx=x+dx,ny=y+dy;
      if(nx<0||ny<0||nx>=width||ny>=height)continue;
      const n=ny*width+nx;
      if(gone[n])continue;
      if(dist(n)<=tolerance||(light(n)&&between(i,n)<=5)){gone[n]=1;queue[tail++]=n;}
    }
  }
  const removed=tail/(width*height);
  if(removed<0.03)throw new ImageError('No plain backdrop was found, so nothing was removed.');
  if(removed>0.97)throw new ImageError('Almost the whole image looked like backdrop, so nothing was kept.');
  const out=Buffer.from(rgba);
  for(let i=0;i<width*height;i++)if(gone[i])out[i*4+3]=0;
  // Soften the cut: pixels touching the removed area fade by how far their colour is from the backdrop, and lose the backdrop tint.
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*width+x;
    if(gone[i])continue;
    let edge=false;
    for(let dy=-1;dy<=1&&!edge;dy++)for(let dx=-1;dx<=1;dx++){
      const nx=x+dx,ny=y+dy;
      if(nx>=0&&ny>=0&&nx<width&&ny<height&&gone[ny*width+nx]){edge=true;break;}
    }
    if(!edge)continue;
    const d=dist(i),a=Math.max(0,Math.min(1,(d-tolerance*0.45)/(tolerance*1.6)));
    if(a<1)for(let c=0;c<3;c++)out[i*4+c]=Math.max(0,Math.min(255,Math.round(bg[c]+(rgba[i*4+c]-bg[c])/Math.max(a,0.25))));
    out[i*4+3]=Math.round(rgba[i*4+3]*a);
  }
  return {png:encodePng({width,height,rgba:out}),removed};
}
