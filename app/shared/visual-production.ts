export const layerKinds=['Background','Environment','Midground','Character','Object','Foreground','Atmosphere','Lighting','Shadow'] as const;
export const blendModes=['source-over','multiply','screen','overlay','soft-light'] as const;
export type LayerKind=typeof layerKinds[number];
export type BlendMode=typeof blendModes[number];
export type Box={x:number;y:number;width:number;height:number};
export type Layer={id:string;assetId:string;libraryId:string|null;identityId:string|null;title:string;kind:LayerKind;
  x:number;y:number;width:number;height:number;scale:number;rotation:number;anchorX:number;anchorY:number;opacity:number;
  visible:boolean;locked:boolean;depth:number;blend:BlendMode;crop:Box|null;mask:'none'|'ellipse';shadow:number;lighting:number;
  group:string;capability:'flat'|'layer';rig:string};
export type Composition={layers:Layer[]};
export type VisualVersion={version:number;created:number;approved:boolean};
export type CompositionRecord={doc:Composition;version:number;approvedVersion:number|null;stale:boolean;history:VisualVersion[];issues:VisualIssue[]};
export type VisualIssue={severity:'Blocking'|'Warning'|'Info';text:string};
export type VisualRequirement={key:string;identityId:string|null;category:string;title:string;uses:{sceneId:string;shotId:string}[];status:string;
  compatible:string[];assignedId:string|null;generationId:string|null;estimatedSeconds:number|null;reason:string;failure?:string|null};
export type VisualLibraryMeta={projectId:string|null;identityId:string|null;locked:boolean;archived:boolean;version:number};
export type VisualAnalysis={approved:boolean;rows:VisualRequirement[];status:{completed:number;total:number};library:Record<string,VisualLibraryMeta>;identities:{id:string;name:string;kind:string}[];shotStatus:Record<string,{approved:boolean;stale:boolean;version:number}>;shots:Record<string,{id:string;title:string;seconds:number}[]>};
export const emptyVisualComposition:Composition={layers:[]};
export const frameSize=(format:string):[number,number]=>format==='9:16'?[540,960]:format==='1:1'?[720,720]:[960,540];
export const draftLayer=(assetId:string,title:string,kind:LayerKind,libraryId:string|null=null,identityId:string|null=null):Layer=>({
  id:crypto.randomUUID(),assetId,title,kind,libraryId,identityId,x:.5,y:.5,width:kind==='Background'?1:.5,height:kind==='Background'?1:.75,
  scale:1,rotation:0,anchorX:.5,anchorY:.5,opacity:1,visible:true,locked:false,depth:0,blend:'source-over',crop:null,
  mask:'none',shadow:0,lighting:1,group:'',capability:kind==='Background'?'flat':'layer',rig:''
});
type Drawable=CanvasImageSource&{width:number;height:number};
export function renderComposition(ctx:CanvasRenderingContext2D,doc:Composition,images:ReadonlyMap<string,Drawable>,width:number,height:number,onLayer?:(position:'after',index:number)=>void){
  ctx.clearRect(0,0,width,height);ctx.fillStyle='#15131d';ctx.fillRect(0,0,width,height);
  for(const [index,layer] of doc.layers.entries()){
    const img=images.get(layer.assetId);
    if(!img||!layer.visible||layer.opacity<=0){onLayer?.('after',index);continue;}
    const w=width*layer.width,h=height*layer.height;
    const offsetX=-w*layer.anchorX,offsetY=-h*layer.anchorY;
    const crop=layer.crop??{x:0,y:0,width:1,height:1};
    const sx=img.width*crop.x,sy=img.height*crop.y,sw=img.width*crop.width,sh=img.height*crop.height;
    if(!sw||!sh){onLayer?.('after',index);continue;}
    const fit=layer.kind==='Background'||layer.kind==='Environment'?Math.max(w/sw,h/sh):Math.min(w/sw,h/sh);
    const iw=sw*fit,ih=sh*fit,ox=offsetX+(w-iw)/2,oy=offsetY+(h-ih)/2;
    ctx.save();ctx.translate(width*layer.x,height*layer.y);ctx.rotate(layer.rotation*Math.PI/180);ctx.scale(layer.scale,layer.scale);
    ctx.globalAlpha=layer.opacity;ctx.globalCompositeOperation=layer.blend;if(layer.lighting!==1)ctx.filter='brightness('+layer.lighting+')';
    // Clip cropped backgrounds to the layer box. Subjects can cast an optional local shadow.
    if(layer.mask==='ellipse'||layer.kind==='Background'||layer.kind==='Environment'){
      ctx.beginPath();
      if(layer.mask==='ellipse')ctx.ellipse(offsetX+w/2,offsetY+h/2,w/2,h/2,0,0,Math.PI*2);
      else ctx.rect(offsetX,offsetY,w,h);
      ctx.clip();
    }
    if(layer.shadow>0){ctx.shadowColor='rgba(0,0,0,.65)';ctx.shadowBlur=layer.shadow*15;ctx.shadowOffsetY=layer.shadow*7;}
    ctx.drawImage(img,sx,sy,sw,sh,ox,oy,iw,ih);
    ctx.restore();onLayer?.('after',index);
  }
}
