import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {CreativeError} from '../creative/providers.mjs';

const names=['FACE','HAND','POSE'].map(s=>'WANDERER_'+s+'_MODEL');
const script=fileURLToPath(new URL('./landmarks.py',import.meta.url));
const error=(status,message)=>new CreativeError(status,message);
const point=p=>Array.isArray(p)&&p.length===2&&p.every(x=>Number.isFinite(x)&&x>=0&&x<=1);
const cleanPoint=p=>point(p)?p:null;
const color=c=>Array.isArray(c)&&c.length===3&&c.every(x=>Number.isInteger(x)&&x>=0&&x<=255);
export function validateLandmarks(rows,count){
  if(!Array.isArray(rows)||rows.length!==count)throw error(422,'The local detector did not return one result for each frame.');
  return rows.map(row=>{
    const f=row?.face;
    const face=point(f?.mouth)&&point(f?.nose)&&Array.isArray(f.eyes)&&f.eyes.length===2&&f.eyes.every(point)&&point(f.jaw)&&
      Number.isFinite(f.width)&&f.width>.005&&f.width<=.5&&Number.isFinite(f.opening)&&f.opening>=0&&f.opening<=.3&&
      Number.isFinite(f.angle)&&Math.abs(f.angle)<=Math.PI&&color(f.skin)&&color(f.lip)?f:null;
    const pose=Object.fromEntries(Object.entries(row?.pose??{}).filter(([k,p])=>/^(11|12|13|14|15|16|23|24|25|26|27|28)$/.test(k)&&point(p)));
    return {face,hands:{left:cleanPoint(row?.hands?.left),right:cleanPoint(row?.hands?.right)},pose};
  });
}

export function detectLandmarks(rows,signal){
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>/^(PATH|HOME|LANG|LC_[A-Z]+|TMPDIR|SystemRoot)$/.test(k)||names.includes(k)));
  if(!names.some(k=>env[k]))throw error(409,'Set a local MediaPipe face, hand or pose model path before analyzing frames. No model is downloaded.');
  return new Promise((resolve,reject)=>{
    const child=spawn(process.env.WANDERER_VISION_PYTHON||'python3',[script],{env,signal:AbortSignal.any([signal,AbortSignal.timeout(120_000)]),stdio:['pipe','pipe','ignore']});
    let output='',size=0;
    child.stdout.setEncoding('utf8').on('data',v=>{size+=Buffer.byteLength(v);if(size>256_000)child.kill();else output+=v;});
    child.stdin.on('error',()=>{});child.stdin.end(JSON.stringify(rows));
    child.on('error',()=>reject(error(503,'Local landmark detection could not run. Check Python, MediaPipe and the configured model files.')));
    child.on('close',code=>{
      if(code!==0)return reject(error(503,'Landmark detection failed. Check the optional Python dependencies and local model files.'));
      try{resolve(validateLandmarks(JSON.parse(output),rows.length));}catch(e){reject(e instanceof CreativeError?e:error(422,'The local detector returned unreadable landmarks.'));}
    });
  });
}
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
export function describeConsistency(frames,others=[]){
  const observations=[];
  for(let i=1;i<frames.length;i++){
    const a=frames[i-1],b=frames[i],keys=Object.keys(a.pose).filter(k=>b.pose[k]);
    if(keys.length>=4&&keys.reduce((n,k)=>n+dist(a.pose[k],b.pose[k]),0)/keys.length>.17)
      observations.push({frame:i+1,message:'Large change in tracked joint positions. Check for unintended pose or crop jumps.'});
    if(a.face&&b.face&&dist(a.face.mouth,b.face.mouth)>.16)
      observations.push({frame:i+1,message:'The mouth anchor shifts sharply between frames.'});
  }
  const faces=frames.filter(f=>f.face).map(f=>f.face),comparison=others.flat().filter(f=>f.face).map(f=>f.face);
  if(faces.length&&comparison.length){
    const avg=group=>group.reduce((n,f)=>n+f.width/Math.max(.01,dist(...f.eyes)),0)/group.length;
    const colorAverage=group=>[0,1,2].map(c=>group.reduce((n,f)=>n+f.skin[c],0)/group.length);
    const a=avg(faces),b=avg(comparison),rgb=colorAverage(faces),other=colorAverage(comparison);
    if(Math.abs(a-b)/Math.max(.01,a,b)>.30||Math.hypot(...rgb.map((c,i)=>c-other[i]))>78)
      observations.push({frame:null,message:'Face proportions or cheek colors differ from other analyzed shots for this character. Check perspective, lighting and appearance manually.'});
  }
  return {frames:frames.length,faces:faces.length,hands:frames.filter(f=>f.hands.left||f.hands.right).length,
    poses:frames.filter(f=>Object.keys(f.pose).length>=4).length,comparisons:comparison.length,observations:observations.slice(0,24)};
}

export function trackPoints(frames,target){
  return frames.map(f=>{
    const p=target==='face'?f.face?.nose:target==='mouth'?f.face?.mouth:f.hands[target==='left-hand'?'left':'right'];
    return p?{x:p[0],y:p[1]}:null;
  });
}
