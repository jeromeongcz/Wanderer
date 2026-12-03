export type Crop={x:number;y:number;width:number;height:number;w:number;h:number};
export type PreparedFrame={src:string;duration:number;crop:Crop;digest:string};
type Cue={start:number;end:number;frame:number};
type MouthPatch={mouth:[number,number];width:number;opening:number;angle:number;skin:[number,number,number];lip:[number,number,number]};
export type Attachment={parent:string;track?:'face'|'mouth'|'left-hand'|'right-hand';x:number;y:number;scale:number;poses:({x:number;y:number}|null)[]};
export type Layer={id:string;kind:string;subjectId:string;start:number;end:number;speed:number;phase:number;loop:boolean;hold:boolean;frames:PreparedFrame[];z:number;index:number;count:number;zoom:number;scroll:number;travel:number;fit:'cover'|'subject'|'close-up'|'overlay';attach?:Attachment;mouthCues?:Cue[];autoMouthFrames?:(MouthPatch|null)[];autoMouthExcluded?:[number,number][];autoMouthCues?:Cue[]};
export type Effect={start:number;end:number;kind:'fog'|'rain'|'snow'|'embers'|'wind'|'water'|'fire'|'shadow'|'light';intensity:number};
export type SequenceShot={id:string;seconds:number;start:number;end:number;sourceOffset?:number;layers:Layer[];camera:{pan:number;tilt:number;zoom:number;shake:number;focus?:number;start:number;end:number};effects:Effect[]};
export function sequenceFrame(layer:Layer,time:number):PreparedFrame|null{
  if(time<layer.start||time>=layer.end)return null;
  if(layer.mouthCues){const cue=layer.mouthCues.find(c=>time>=c.start&&time<c.end);return layer.frames[cue?.frame??0]??null;}
  let elapsed=(time-layer.start)*layer.speed+layer.phase;
  const total=layer.frames.reduce((t,f)=>t+f.duration,0);
  if(!total)return null;
  if(layer.loop)elapsed=((elapsed%total)+total)%total;
  if(elapsed>=total)return layer.hold?layer.frames.at(-1)!:null;
  for(const f of layer.frames){if(elapsed<f.duration)return f;elapsed-=f.duration;}
  return layer.frames.at(-1)??null;
}
const limit=(x:number,min:number,max:number)=>Math.min(max,Math.max(min,x));
const wrap=(x:number,w:number)=>((x%w)+w)%w;
/** Rasterize a tracked three-pose mouth patch directly into the shared preview and export canvas. */
function drawMouthPatch(ctx:CanvasRenderingContext2D,patch:MouthPatch,cue:number,x:number,y:number,w:number,h:number){
  const width=w*patch.width;
  if(width<1)return;
  const radius=width*.78;
  const opening=Math.min(width*.75,h*patch.opening);
  const patchHeight=Math.max(width*.38,opening*.88);
  ctx.save();
  ctx.translate(x+w*patch.mouth[0],y+h*patch.mouth[1]);ctx.rotate(patch.angle);
  const rgb=patch.skin.join(','),fill=ctx.createRadialGradient(0,0,.64,0,0,1);
  fill.addColorStop(0,'rgba('+rgb+',1)');fill.addColorStop(1,'rgba('+rgb+',0)');
  ctx.save();ctx.scale(radius,patchHeight);ctx.fillStyle=fill;ctx.fillRect(-1,-1,2,2);ctx.restore();
  const mouthHalf=width*(cue===2?.27:.47),height=width*(cue===0?.046:cue===1?.19:.31);
  ctx.fillStyle='rgb('+patch.lip.map((c,i)=>Math.round(c*.66+(patch.skin[i]??0)*.12)).join(',')+')';
  ctx.beginPath();ctx.ellipse(0,0,mouthHalf,height,0,0,Math.PI*2);ctx.fill();
  if(cue!==0){
    ctx.fillStyle='rgba(37,14,18,.8)';ctx.beginPath();ctx.ellipse(0,height*.09,mouthHalf*.83,height*.71,0,0,Math.PI*2);ctx.fill();
  }
  ctx.restore();
}
export function drawSequence(ctx:CanvasRenderingContext2D,w:number,h:number,shot:SequenceShot,images:ReadonlyMap<string,CanvasImageSource>,time:number){
  time+=shot.sourceOffset??0;
  ctx.fillStyle='#101922';ctx.fillRect(0,0,w,h);
  const cam=shot.camera;
  const p=limit((time-cam.start)/Math.max(.001,cam.end-cam.start),0,1);
  const scale=1+cam.zoom*p, jitter=Math.sin((time+shot.start)*19)*cam.shake;
  const pan=(cam.pan*(p-.5)+jitter)*w, tilt=cam.tilt*(p-.5)*h;
  const placements=new Map<string,{x:number;y:number;width:number;height:number;index:number}>();
  for(const l of shot.layers){
    const f=sequenceFrame(l,time), image=f&&images.get(f.src);
    if(!image||!f)continue;
    const g=f.crop;
    if(l.attach){
      const parent=placements.get(l.attach.parent);
      if(!parent)continue;
      const tracked=l.attach.poses[parent.index];
      if(l.attach.track&&!tracked)continue;
      const anchor=tracked??l.attach;
      const height=parent.height*l.attach.scale,width=height*g.width/g.height;
      ctx.drawImage(image,g.x,g.y,g.width,g.height,parent.x+parent.width*anchor.x-width/2,parent.y+parent.height*anchor.y-height/2,width,height);
    }else if(l.fit==='cover'){
      const size=Math.max(w/g.width,h/g.height)*Math.max(1.15,scale*1.15), iw=g.width*size,ih=g.height*size;
      const dx=limit(pan*(.25+l.z/100),-(iw-w)/2,(iw-w)/2);
      const dy=limit(tilt,-(ih-h)/2,(ih-h)/2);
      const x=(w-iw)/2-dx, y=(h-ih)/2-dy;
      if(cam.focus&&l.z<20){ctx.save();ctx.filter='blur('+cam.focus*p*h/720+'px)';}
      if(l.scroll){
        const scroll=(shot.start+time)*l.scroll*w,shift=-wrap(-x+scroll,iw);
        for(let k=shift;k<w;k+=iw)ctx.drawImage(image,g.x,g.y,g.width,g.height,k,y,iw+.5,ih);
      }else ctx.drawImage(image,g.x,g.y,g.width,g.height,x,y,iw,ih);
      if(cam.focus&&l.z<20)ctx.restore();
    }else{
      const length=Math.max(.001,l.end-l.start),progress=limit((time-l.start)/length,0,1);
      const height=Math.min(h*l.zoom*scale,w*.86*g.height/g.width);
      const width=height*g.width/g.height;
      const slot=(l.index+1)/(l.count+1);
      const x=w*slot-width/2+(progress-.5)*w*l.travel-limit(pan,-w*.12,w*.12);
      const anchor=l.fit==='close-up'?h*.07:(l.fit==='overlay'?h*.70:h*.88)-height;
      const y=anchor-limit(tilt,-h*.07,h*.07);
      const index=l.frames.indexOf(f);
      placements.set(l.id,{x,y,width,height,index});
      ctx.drawImage(image,g.x,g.y,g.width,g.height,x,y,width,height);
      const patch=l.autoMouthFrames?.[index],cue=l.autoMouthCues?.find(c=>c.start<=time&&time<c.end);
      if(patch&&cue&&!l.autoMouthExcluded?.some(([a,b])=>time>=a&&time<b))drawMouthPatch(ctx,patch,cue.frame,x,y,width,height);
    }
  }
  for(const e of shot.effects){
    if(time<e.start||time>=e.end)continue;
    const elapsed=shot.start+time;
    ctx.save();
    if(e.kind==='fog'){
      for(let i=0;i<8;i++){
        const x=wrap(i*w*.33+elapsed*w*.025,w*1.8)-w*.4,y=h*(.51+i%4*.095),r=w*.24;
        ctx.save();ctx.translate(x,y);ctx.scale(1,.16);
        const g=ctx.createRadialGradient(0,0,1,0,0,r);
        g.addColorStop(0,'rgba(153,183,197,'+(.18*e.intensity)+')');g.addColorStop(1,'rgba(153,183,197,0)');
        ctx.fillStyle=g;ctx.fillRect(-r,-r,r*2,r*2);ctx.restore();
      }
    }else if(e.kind==='water'){
      ctx.strokeStyle='#a4c9d1';ctx.lineWidth=Math.max(1,w*.0018);ctx.globalAlpha=Math.min(.30,e.intensity*.20);
      for(let i=0;i<12;i++){
        const x=wrap(i*w*.283+elapsed*w*.013,w),y=h*(.69+i%6*.043),r=w*(.024+.014*Math.sin(i+elapsed*2));
        ctx.beginPath();ctx.ellipse(x,y,r,r*.09,0,Math.PI,Math.PI*2);ctx.stroke();
      }
    }else if(['fire','shadow','light'].includes(e.kind)){
      const dark=e.kind==='shadow',warm=e.kind==='fire',x=w*(warm?.60:.50),y=h*(warm?.73:.44),r=w*(warm?.22:.51);
      const pulse=warm?.21+.06*Math.sin(elapsed*16)+.026*Math.sin(elapsed*9):.14+.04*Math.sin(elapsed*3);
      const g=ctx.createRadialGradient(x,y,0,x,y,r),tint=dark?'0,0,0':warm?'253,139,56':'214,231,240';
      g.addColorStop(0,'rgba('+tint+','+Math.min(.6,pulse*e.intensity)+')');g.addColorStop(1,'rgba('+tint+',0)');
      ctx.globalCompositeOperation=dark?'source-over':'screen';ctx.fillStyle=g;ctx.fillRect(0,0,w,h);
    }else{
      const rain=e.kind==='rain',wind=e.kind==='wind',ember=e.kind==='embers';
      ctx.strokeStyle=rain?'#b1c7d7':'#d6e6ed';ctx.fillStyle=ember?'#ff9b43':'#e9effb';ctx.globalAlpha=.43*e.intensity;
      const quantity=rain?160:wind?40:65;
      for(let i=0;i<quantity;i++){
        const x=wrap(i*163.287+elapsed*(wind?w*.17:-w*.021)+Math.sin(i+elapsed*1.4)*w*.015,w);
        const y=wrap(i*137.315+elapsed*(rain?h*.84:ember?-h*.12:wind?h*.01:h*.07),h);
        if(rain||wind){ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+(wind?w*.025:-w*.008),y+(rain?h*.029:h*.006));ctx.stroke();}
        else{ctx.beginPath();ctx.arc(x,y,Math.max(1,w*(.0008+(i%5)*.00024)),0,Math.PI*2);ctx.fill();}
      }
    }
    ctx.restore();
  }
}
