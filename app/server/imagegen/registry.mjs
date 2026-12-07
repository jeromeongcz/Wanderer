import {open,realpath,stat} from 'node:fs/promises';
import {join,resolve,sep} from 'node:path';
import {renderingStyles} from '../../shared/image-generation-v2.ts';
import {renderingStyleByName} from '../../shared/rendering-styles.ts';
const natural={steps:28,cfg:6,sampler:'dpmpp_2m',scheduler:'karras'};
export const checkpointModels={
 sdxl:{label:'Stable Diffusion XL',match:/^sd_xl_base_1\.0(\.safetensors)?$/i,styles:[...renderingStyles],defaults:{...natural,steps:25},style:'natural',use:'General-purpose SDXL',license:'https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0'},
 animagine:{label:'Animagine XL',match:/^animagine-xl-3\.1(\.safetensors)?$/i,styles:['Anime','2D Cartoon'],defaults:{steps:28,cfg:5,sampler:'euler_ancestral',scheduler:'normal'},style:'tags',use:'Anime and anime-influenced 2D cartoon',license:'https://huggingface.co/cagliostrolab/animagine-xl-3.1'},
 juggernaut:{label:'Juggernaut XL',match:/^juggernaut[^/\\]*\.safetensors$/i,styles:['Photorealistic','Documentary'],defaults:natural,style:'natural',use:'Cinematic photography',license:'Check the exact installed version and publisher license'},
 realvis:{label:'RealVisXL',match:/^realvisxl[^/\\]*\.safetensors$/i,styles:['Photorealistic','Documentary'],defaults:natural,style:'natural',use:'Realistic portraits',license:'Check the exact installed version and publisher license'},
 dreamshaper:{label:'DreamShaper XL',match:/^dreamshaper[^/\\]*xl[^/\\]*\.safetensors$/i,styles:['Illustrated','Painterly','Stylized 3D'],defaults:natural,style:'natural',use:'Fantasy illustration',license:'Check the exact installed version and publisher license'},
};
/** Inspect the bounded safetensors header, never deserialize model weights. Reject refiners, SD1/2, Flux and 9-channel inpaint UNets. */
export async function inspectSdxl(path){
 let fd;try{fd=await open(path,'r');const b=Buffer.alloc(8);if((await fd.read(b,0,8,0)).bytesRead!==8)return false;
 const n=Number(b.readBigUInt64LE());if(!Number.isSafeInteger(n)||n<2||n>8*1024*1024)return false;
 const h=Buffer.alloc(n);if((await fd.read(h,0,n,8)).bytesRead!==n)return false;
 const entries=Object.entries(JSON.parse(h.toString()));
 return entries.some(([k,v])=>/input_blocks\.0\.0\.weight$/.test(k)&&v?.shape?.[1]===4)&&entries.some(([k,v])=>/attn2\.to_k\.weight$/.test(k)&&v?.shape?.[1]===2048)&&entries.some(([k])=>/conditioner\.embedders\.1\./.test(k));
 }catch{return false;}finally{await fd?.close();}
}
export async function discoverRegistry(names,folders=[],customStyles={}){
 const rows=[];for(const filename of names.filter(n=>typeof n==='string')){
 const basename=filename.split(/[\\/]/).at(-1),known=Object.entries(checkpointModels).find(([,m])=>m.match.test(basename));
 let verified=false,bytes=null;
 for(const folder of folders){try{const root=await realpath(folder),path=await realpath(resolve(join(root,filename)));if(!path.startsWith(root+sep))continue;
 if(await inspectSdxl(path)){verified=true;bytes=(await stat(path)).size;break;}}catch{/* inaccessible model: explicit unverified result */}}
 const compatible=verified||!!known&&['sdxl','animagine'].includes(known[0]);
 rows.push({id:known?.[0]??filename,filename,label:known?.[1].label??basename,compatible,styles:known?.[1].styles??(customStyles[filename]??[]),custom:!known,verified,bytes,
 reason:compatible?(verified?'SDXL tensor architecture verified; recipe quality needs local review':'Legacy validated SDXL recipe'):'SDXL compatibility unverified: readable safetensors tensor header required',license:known?.[1].license??'Check custom checkpoint publisher license'});
 }return rows;
}
export function routeCheckpoint({registry,override,overrideScope='Asset',project,style,global}){
 const exact=value=>registry.find(r=>(r.filename===value)&&r.compatible)??registry.find(r=>r.id===value&&r.compatible);
 for(const [value,reason] of [[override,overrideScope+' override'],[project,'Project override']])if(value){const row=exact(value);if(!row)throw new Error(reason+' checkpoint is not installed or incompatible. Wanderer never downloads models automatically.');if(!row.styles.includes(style))throw new Error(reason+' checkpoint does not declare support for '+style+'. Choose a compatible checkpoint.');return {...row,reason};}
 const preferred=renderingStyleByName(style)?.recommendedModels.includes('animagine')?['animagine','sdxl']:['Photorealistic','Documentary'].includes(style)?['juggernaut','realvis','sdxl']:['dreamshaper','sdxl'];
 const def=exact(global);if(def&&def.styles.includes(style))return {...def,reason:'Compatible global default'};
 const warning=global?'Global checkpoint preference '+global+(def?' does not support '+style:' is not installed or verified')+'. A compatible automatic checkpoint was selected.':null;
 const fit=preferred.map(exact).find(r=>r&&r.styles.includes(style));if(fit)return {...fit,reason:'Automatic · rendering style-compatible checkpoint',warning};
 const fallback=registry.find(r=>r.compatible&&r.styles.includes(style));if(fallback)return {...fallback,reason:'Automatic · compatible fallback',warning};
 throw new Error('No verified checkpoint supports '+style+'. Install or validate a compatible SDXL checkpoint; no style substitution was made.');
}
