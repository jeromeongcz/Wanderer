import {createHash} from 'node:crypto';
import {validatePng} from './png.mjs';
import {decodePng} from './matte.mjs';
/** Bounded local pixel checks. Semantic identity/style/panels/pose are explicitly unverified. */
export function inspectArtwork(bytes,{width,height,alpha=false,previous=null}={}){
 const info=validatePng(bytes,{expect:width&&height?{width,height}:null});
 const {rgba}=decodePng(bytes),sample=[];let empty=0,solid=0,minLight=255,maxLight=0;
 for(let y=0;y<16;y++)for(let x=0;x<16;x++){
  const i=(Math.min(info.height-1,Math.floor((y+.5)*info.height/16))*info.width+Math.min(info.width-1,Math.floor((x+.5)*info.width/16)))*4;
  sample.push(...rgba.subarray(i,i+4));if(rgba[i+3]<16)empty++;if(rgba[i+3]>96){solid++;const light=.2126*rgba[i]+.7152*rgba[i+1]+.0722*rgba[i+2];minLight=Math.min(minLight,light);maxLight=Math.max(maxLight,light);}
 }
 const digest=createHash('sha256').update(rgba).digest('hex'),warnings=[],blocking=[];
 if(alpha&&(!info.alpha||empty<2))warnings.push('Required transparency is absent; prepare a cut-out before approval.');
 if(alpha&&!solid)blocking.push('No visible subject pixels detected.');
 if(!alpha&&!solid)warnings.push('No visible pixels in the sampled opaque artwork; inspect for blank output.');
 if(!alpha&&solid&&maxLight-minLight<2)warnings.push('Almost uniform sampled luminance; inspect for blank or unintended flat artwork.');
 let difference=null;
 if(previous?.sample?.length===sample.length){difference=sample.reduce((n,v,i)=>n+Math.abs(v-previous.sample[i]),0)/(sample.length*255);
  if(digest===previous.digest)warnings.push('Identical to the preceding frame.');
  else if(difference<.005)warnings.push('Near-identical to the preceding frame; review intended motion.');
  else if(difference>.4)warnings.push('Large visual change from the preceding frame; review continuity.');}
 return {version:2,width:info.width,height:info.height,digest,sample,difference,visibleSamples:solid,luminanceRange:solid?maxLight-minLight:null,warnings,blocking,
  unverified:['subject identity','pose semantics','shot composition','environment continuity','visible text legibility','comic panel layout','rendering style'],review:'Pixel checks and optional landmark analysis are hints; human artwork review is required.'};
}
