export type Crop={x:number;y:number;width:number;height:number;w:number;h:number};
export type PreparedFrame={src:string;duration:number;crop:Crop;digest:string};
export type Layer={id:string;kind:string;subjectId:string;start:number;end:number;speed:number;phase:number;loop:boolean;hold:boolean;frames:PreparedFrame[];z:number;index:number;count:number;zoom:number;scroll:number;travel:number;fit:'cover'|'subject'|'overlay';mouthCues?:{start:number;end:number;frame:number}[]};
export type Effect={start:number;end:number;kind:'fog'|'rain'|'snow'|'embers'|'wind';intensity:number};
export type SequenceShot={id:string;seconds:number;start:number;end:number;layers:Layer[];camera:{pan:number;tilt:number;zoom:number;shake:number;start:number;end:number};effects:Effect[]};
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
export function drawSequence(ctx:CanvasRenderingContext2D,w:number,h:number,shot:SequenceShot,images:ReadonlyMap<string,CanvasImageSource>,time:number){
  ctx.fillStyle='#101922';ctx.fillRect(0,0,w,h);
  const cam=shot.camera;
  const p=limit((time-cam.start)/Math.max(.001,cam.end-cam.start),0,1);
  const scale=1+cam.zoom*p, jitter=Math.sin((time+shot.start)*19)*cam.shake;
  const pan=(cam.pan*(p-.5)+jitter)*w, tilt=cam.tilt*(p-.5)*h;
  for(const l of shot.layers){
    const f=sequenceFrame(l,time), image=f&&images.get(f.src);
    if(!image||!f)continue;
    const g=f.crop;
    if(l.fit==='cover'){
      const size=Math.max(w/g.width,h/g.height)*Math.max(1.15,scale*1.15), iw=g.width*size,ih=g.height*size;
      const dx=limit(pan*(.25+l.z/100),-(iw-w)/2,(iw-w)/2);
      const dy=limit(tilt,-(ih-h)/2,(ih-h)/2);
      const x=(w-iw)/2-dx, y=(h-ih)/2-dy;
      if(l.scroll){
        const scroll=(shot.start+time)*l.scroll*w,shift=-wrap(-x+scroll,iw);
        for(let k=shift;k<w;k+=iw)ctx.drawImage(image,g.x,g.y,g.width,g.height,k,y,iw+.5,ih);
      }else ctx.drawImage(image,g.x,g.y,g.width,g.height,x,y,iw,ih);
    }else{
      const length=Math.max(.001,l.end-l.start),progress=limit((time-l.start)/length,0,1);
      const height=Math.min(h*l.zoom*scale,w*.86*g.height/g.width);
      const width=height*g.width/g.height;
      const slot=(l.index+1)/(l.count+1);
      const x=w*slot-width/2+(progress-.5)*w*l.travel-limit(pan,-w*.12,w*.12);
      const y=(l.fit==='overlay'?h*.70:h*.88)-height-limit(tilt,-h*.07,h*.07);
      ctx.drawImage(image,g.x,g.y,g.width,g.height,x,y,width,height);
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
