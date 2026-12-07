// ComfyUI text-to-image workflow for Wanderer. Built in code (no templates to pick, no nodes to connect) and validated before every submit.
// Compatible SDXL checkpoints are discovered and validated before dispatch.
import {checkpointModels} from './registry.mjs';
export const models=checkpointModels;
export const modelIds=Object.keys(models);
export const samplers=['dpmpp_2m','euler_ancestral','euler'];
export const schedulers=['karras','normal'];

// SDXL and Animagine work best near 1024 pixels on the long side. All sizes are multiples of 8.
export const sizes={
  draft:{landscape:[1024,576],portrait:[576,1024],square:[768,768]},
  standard:{landscape:[1152,648],portrait:[648,1152],square:[896,896]},
  high:{landscape:[1344,768],portrait:[768,1344],square:[1024,1024]},
};
export const orientationOf=format=>format==='9:16'?'portrait':format==='1:1'?'square':'landscape';
/** Backgrounds follow the project's shape. Characters are portrait and objects square, since they become separate layers. */
export const shapes=['auto','landscape','portrait','square'];
export function dimensions(quality,format,kind='background',shape='auto'){
  const row=sizes[quality];
  if(!row)throw new Error('Choose Draft, Standard, or High quality.');
  if(!shapes.includes(shape))throw new Error('Choose a valid picture shape.');
  if(shape!=='auto')return row[shape];
  return row[kind==='character'?'portrait':kind==='object'?'square':orientationOf(format)];
}

const limit=(value,low,high,name)=>{
  if(typeof value!=='number'||!Number.isFinite(value)||value<low||value>high)throw new Error(`${name} must be between ${low} and ${high}.`);
  return value;
};
/** Standard seven-node workflow: checkpoint, positive and negative text, empty latent, sampler, VAE decode, PreviewImage. */
export function buildWorkflow({checkpoint,positive,negative,width,height,seed,steps,cfg,sampler,scheduler,denoise=1,reference=null,pose=null,source=null,verifiedCheckpoint=false}){
  const flow={
    1:{class_type:'CheckpointLoaderSimple',inputs:{ckpt_name:checkpoint}},
    2:{class_type:'CLIPTextEncode',inputs:{text:positive,clip:['1',1]}},
    3:{class_type:'CLIPTextEncode',inputs:{text:negative,clip:['1',1]}},
    4:{class_type:'EmptyLatentImage',inputs:{width,height,batch_size:1}},
    5:{class_type:'KSampler',inputs:{model:['1',0],seed,steps,cfg,sampler_name:sampler,scheduler,positive:['2',0],negative:['3',0],latent_image:['4',0],denoise}},
    6:{class_type:'VAEDecode',inputs:{samples:['5',0],vae:['1',2]}},
    // PreviewImage writes to ComfyUI's temp folder, so generated files do not pile up in its output folder.
    7:{class_type:'PreviewImage',inputs:{images:['6',0]}},
  };
  if(reference){
    const {filename,adapter,clip,weight}=reference;
    if(typeof filename!=='string'||!/^wanderer-ref-[0-9a-f-]{36}\.(png|jpg|webp) \[temp\]$/.test(filename))throw new Error('Reference is not a Wanderer temporary image.');
    if(typeof adapter!=='string'||!/(^|[\\/])ip-adapter-plus_sdxl_vit-h\.safetensors$/i.test(adapter))throw new Error('Use the SDXL Plus ViT-H adapter.');
    if(typeof clip!=='string'||!/(^|[\\/])CLIP-ViT-H-14-laion2B-s32B-b79K\.safetensors$/i.test(clip))throw new Error('Use the matching CLIP Vision ViT-H encoder.');
    limit(weight,.05,1.25,'Reference strength');
    const startAt=limit(reference.startAt??0,0,1,'Reference start'),endAt=limit(reference.endAt??1,0,1,'Reference end');
    if(endAt<=startAt)throw new Error('Reference conditioning must end after it begins.');
    flow[8]={class_type:'LoadImage',inputs:{image:filename}};
    flow[9]={class_type:'IPAdapterModelLoader',inputs:{ipadapter_file:adapter}};
    flow[10]={class_type:'CLIPVisionLoader',inputs:{clip_name:clip}};
    flow[11]={class_type:'IPAdapterAdvanced',inputs:{model:['1',0],ipadapter:['9',0],image:['8',0],clip_vision:['10',0],
      weight,weight_type:'linear',combine_embeds:'concat',start_at:startAt,end_at:endAt,embeds_scaling:'V only'}};
    flow[5].inputs.model=['11',0];
    if(reference.styleOnly){
      flow[11].inputs.weight_type='style transfer';
    }else if(reference.styleReference){
      const style=reference.styleReference;
      if(!/^wanderer-style-[0-9a-f-]{36}\.(png|jpg|webp) \[temp\]$/.test(style.filename))throw new Error('Use a local style reference.');limit(style.weight,.05,1.25,'Style reference strength');
      flow[12]={class_type:'LoadImage',inputs:{image:style.filename}};
      flow[13]={class_type:'IPAdapterAdvanced',inputs:{...flow[11].inputs,model:['11',0],image:['12',0],weight:style.weight,weight_type:'style transfer',start_at:0,end_at:1}};
      flow[5].inputs.model=['13',0];
    }
  }
  if(pose){
    if(!/^wanderer-pose-[0-9a-f-]{36}\.(png|jpg|webp) \[temp\]$/.test(pose.filename)||!poseModel(pose.model))throw new Error('Use a local pose guide and an installed SDXL OpenPose ControlNet.');
    limit(pose.strength,.1,1,'Pose strength');
    let next=Object.keys(flow).length+1;
    const image=String(next++);
    flow[image]={class_type:'LoadImage',inputs:{image:pose.filename}};
    const hint=pose.detect?String(next++):image;
    if(pose.detect)flow[hint]={class_type:'OpenposePreprocessor',inputs:{image:[image,0],detect_body:'enable',detect_hand:'disable',detect_face:'disable',resolution:512}};
    const loader=String(next++),apply=String(next);
    flow[loader]={class_type:'ControlNetLoader',inputs:{control_net_name:pose.model}};
    flow[apply]={class_type:'ControlNetApplyAdvanced',inputs:{positive:['2',0],negative:['3',0],control_net:[loader,0],image:[hint,0],strength:pose.strength,start_percent:0,end_percent:1}};
    flow[5].inputs.positive=[apply,0];flow[5].inputs.negative=[apply,1];
  }
  if(source){
    if(!/^wanderer-source-[0-9a-f-]{36}\.(png|jpg|webp) \[temp\]$/.test(source.filename))throw new Error('Use a saved local source image.');
    let next=Object.keys(flow).length+1;
    const image=String(next++),scale=String(next++),encode=String(next++);
    flow[image]={class_type:'LoadImage',inputs:{image:source.filename}};
    flow[scale]={class_type:'ImageScale',inputs:{image:[image,0],upscale_method:'lanczos',width,height,crop:'disabled'}};
    if(source.mask){
      if(!/^wanderer-mask-[0-9a-f-]{36}\.png \[temp\]$/.test(source.mask))throw new Error('Use a local PNG mask.');
      const mask=String(next++);
      flow[mask]={class_type:'LoadImage',inputs:{image:source.mask}};
      flow[encode]={class_type:'VAEEncodeForInpaint',inputs:{pixels:[scale,0],vae:['1',2],mask:[mask,1],grow_mask_by:6}};
    }else flow[encode]={class_type:'VAEEncode',inputs:{pixels:[scale,0],vae:['1',2]}};
    flow[5].inputs.latent_image=[encode,0];
  }
  validateWorkflow(flow,{checkpoints:[checkpoint],reference,pose,source,verifiedCheckpoint});
  return flow;
}
export const poseModel=name=>typeof name==='string'&&/(?=.*(?:openpose|open.pose))(?=.*(?:sdxl|sd_xl))[^/\\]+\.safetensors$/i.test(name.split(/[\\/]/).at(-1));
const expectedTypes=['CheckpointLoaderSimple','CLIPTextEncode','CLIPTextEncode','EmptyLatentImage','KSampler','VAEDecode','PreviewImage'];
export function validateWorkflow(flow,{checkpoints,reference=null,pose=null,source=null,verifiedCheckpoint=false}){
  const ids=Object.keys(flow??{});
  const expect=[...expectedTypes,...(reference?['LoadImage','IPAdapterModelLoader','CLIPVisionLoader','IPAdapterAdvanced',...(reference.styleReference?['LoadImage','IPAdapterAdvanced']:[])]:[]),
    ...(pose?['LoadImage',...(pose.detect?['OpenposePreprocessor']:[]),'ControlNetLoader','ControlNetApplyAdvanced']:[]),...(source?['LoadImage','ImageScale',source.mask?'VAEEncodeForInpaint':'VAEEncode',...(source.mask?['LoadImage']:[])]:[])];
  if(ids.length!==expect.length||ids.some((id,i)=>id!==String(i+1)||flow[id].class_type!==expect[i]))throw new Error(reference?'The reference workflow must use the validated local graph.':'The image workflow must use the standard seven-node text-to-image graph.');
  const [load,pos,neg,latent,sampler,decode,save]=ids.map(id=>flow[id].inputs);
  if(!checkpoints.includes(load.ckpt_name))throw new Error('The selected checkpoint is not installed.');
  if(![models.sdxl,models.animagine].some(m=>m.match.test(load.ckpt_name.split(/[\\/]/).at(-1)))&&!verifiedCheckpoint)throw new Error('Only Stable Diffusion XL compatible checkpoints with verified architecture are supported.');
  for(const [name,text] of [['Positive prompt',pos.text],['Negative prompt',neg.text]]){
    if(typeof text!=='string'||text.length>4000)throw new Error(`${name} must be text of at most 4000 characters.`);
  }
  if(!pos.text.trim())throw new Error('Write a positive prompt first.');
  for(const side of [latent.width,latent.height]){
    if(!Number.isInteger(side)||side%8||side<256||side>2048)throw new Error('Image width and height must be multiples of 8 between 256 and 2048.');
  }
  if(latent.batch_size!==1)throw new Error('Images are generated one at a time.');
  if(!Number.isSafeInteger(sampler.seed)||sampler.seed<0)throw new Error('The seed must be a non-negative whole number.');
  limit(sampler.steps,1,60,'Steps');limit(sampler.cfg,1,20,'CFG scale');limit(sampler.denoise,.01,1,'Denoise');
  if(!Number.isInteger(sampler.steps))throw new Error('Steps must be a whole number.');
  if(!samplers.includes(sampler.sampler_name))throw new Error('Unsupported sampler.');
  if(!schedulers.includes(sampler.scheduler))throw new Error('Unsupported scheduler.');
  const link=(value,id)=>Array.isArray(value)&&value[0]===id;
  if(!link(pos.clip,'1')||!link(neg.clip,'1')||!link(sampler.model,reference?(reference.styleReference&&!reference.styleOnly?'13':'11'):'1')||!link(sampler.positive,pose?String(7+(reference?(reference.styleReference&&!reference.styleOnly?6:4):0)+3+(pose.detect?1:0)):'2')||!link(sampler.negative,pose?String(7+(reference?(reference.styleReference&&!reference.styleOnly?6:4):0)+3+(pose.detect?1:0)):'3')||!link(sampler.latent_image,source?String(7+(reference?(reference.styleReference&&!reference.styleOnly?6:4):0)+(pose?3+(pose.detect?1:0):0)+3):'4')||!link(decode.samples,'5')||!link(decode.vae,'1')||!link(save.images,'6'))
    throw new Error('The workflow connections are invalid.');
  const edge=(value,id,slot=0)=>Array.isArray(value)&&value.length===2&&value[0]===String(id)&&value[1]===slot;
  for(const node of Object.values(flow))for(const value of Object.values(node.inputs))if(Array.isArray(value)&&(!flow[value[0]]||!Number.isInteger(value[1])||value[1]<0))throw new Error('Invalid workflow edge.');
  if(reference){
    if(!edge(flow[11].inputs.image,8)||!edge(flow[11].inputs.ipadapter,9)||!edge(flow[11].inputs.clip_vision,10)||!edge(flow[11].inputs.model,1))throw new Error('Invalid reference conditioning edges.');
    if(reference.styleReference&&!reference.styleOnly&&(!edge(flow[13].inputs.model,11)||!edge(flow[13].inputs.image,12)))throw new Error('Invalid style reference edges.');
  }
  if(source){const n=7+(reference?(reference.styleReference?6:4):0)+(pose?3+(pose.detect?1:0):0),encode=flow[n+3].inputs;
    if(!edge(flow[n+2].inputs.image,n+1)||!edge(encode.pixels,n+2)||!edge(encode.vae,1,2)||source.mask&&!edge(encode.mask,n+4,1))throw new Error('Invalid source image edges.');}
  return true;
}

// ---- prompts (built locally from the plan; no AI request) ----
const sdxlNegative='lowres, blurry, text, watermark, signature, logo, border, frame, jpeg artifacts, deformed, bad anatomy, extra limbs, cropped, oversaturated';
const animagineQuality='masterpiece, best quality, very aesthetic, absurdres';
const animagineNegative='lowres, bad anatomy, bad hands, text, error, missing fingers, extra digit, fewer digits, cropped, worst quality, low quality, jpeg artifacts, signature, watermark, username, blurry';
const singleFigureNegative=', multiple views, character sheet, reference sheet, turnaround, multiple characters, split screen, collage';
const clean=text=>String(text??'').replace(/\s+/g,' ').trim();
/** Animagine reads short comma-separated tags, so long sentences are split into short fragments. */
export function toTags(...texts){
  const out=[];
  for(const text of texts)for(const part of clean(text).split(/[,;.\n]+/)){
    const tag=part.trim().toLowerCase().replace(/^(and|with|the|a|an)\s+/,'');
    if(tag&&tag.split(" ").length<=10&&!out.includes(tag))out.push(tag);
  }
  return out.slice(0,28);
}
/**
 * context: {kind:'background'|'character'|'object', sceneTitle, art, shot, environment, characters:[{name,description}], style}.
 * kind decides what to ask for, so a background prompt never asks for people.
 */
export function buildPrompts(model,context){
  if(!models[model])throw new Error('Choose Stable Diffusion XL or Animagine XL.');
  const {kind='background',art='',shot='',environment='',characters=[],style='',object=''}=context;
  const subject=kind==='character'?characters[0]:null;
  if(models[model].style==='tags'){
    // A character is drawn on a plain background, so the scene's environment and camera are left out of its tags.
    const tags=[animagineQuality,kind==='background'?'scenery, no humans':subject?'1person, solo, single character, full body, standing, simple background, white background':'no humans, simple background, white background',
      ...(subject?toTags(subject.description,style!=='AI decides'?style:''):kind==='object'?toTags(object,style!=='AI decides'?style:''):toTags(environment,art,shot,style!=='AI decides'?style:''))];
    return {positive:tags.join(', '),negative:animagineNegative+(subject?singleFigureNegative:'')};
  }
  const parts=[
    kind==='background'?`Cinematic establishing shot of ${clean(environment)||'the scene'}, no people`:
      subject?`Full-body illustration of a single character, ${clean(subject.description)||subject.name}, standing, plain background`:`Detailed illustration of ${clean(object)||'an object'}, centred, plain background`,
    clean(art),clean(shot)&&kind==='background'?clean(shot):'',style&&style!=='AI decides'?`${style} style`:'',
    'dramatic lighting, rich detail, consistent colour palette, no text, no watermark',
  ].filter(Boolean);
  return {positive:parts.join(', '),negative:sdxlNegative+(subject?singleFigureNegative:'')};
}
