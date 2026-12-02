/**
 * How to install each item in the Settings system check. Wanderer only explains: it never downloads or installs anything itself.
 * Sources are the publishers' own pages; sizes were read from them. The user runs the command or downloads in a browser.
 */
const HF='https://huggingface.co';
const guides={
  sdxl:{folder:'checkpoints',file:'sd_xl_base_1.0.safetensors',bytes:6938078334,sha256:'31e35c80fc4829d14f90153f4c74cd59c90b779f6afe05a74cd6120b893f7e5b',size:'6.9 GB',page:`${HF}/stabilityai/stable-diffusion-xl-base-1.0`,path:'resolve/main/sd_xl_base_1.0.safetensors',use:'Needed to generate with Stable Diffusion XL.'},
  animagine:{folder:'checkpoints',file:'animagine-xl-3.1.safetensors',bytes:6938325776,sha256:'e3c47aedb06418c6c331443cd89f2b3b3b34b7ed2102a3d4c4408a8d35aad6b0',size:'6.9 GB',page:`${HF}/cagliostrolab/animagine-xl-3.1`,path:'resolve/main/animagine-xl-3.1.safetensors',use:'Needed to generate with Animagine XL.'},
  'ipadapter-node':{folder:'custom_nodes',repo:'https://github.com/cubiq/ComfyUI_IPAdapter_plus',page:'https://github.com/cubiq/ComfyUI_IPAdapter_plus',use:'Third-party code that runs inside ComfyUI. Needed for referenced (consistent) characters.',after:'Quit and reopen ComfyUI, then press Re-check.'},
  'ipadapter-model':{folder:'ipadapter',file:'ip-adapter-plus_sdxl_vit-h.safetensors',bytes:847517512,sha256:'3f5062b8400c94b7159665b21ba5c62acdcd7682262743d7f2aefedef00e6581',size:'850 MB',page:`${HF}/h94/IP-Adapter`,path:'resolve/main/sdxl_models/ip-adapter-plus_sdxl_vit-h.safetensors',use:'Needed for referenced (consistent) characters.'},
  'clip-vision':{folder:'clip_vision',file:'CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors',bytes:2528373448,sha256:'6ca9667da1ca9e0b0f75e46bb030f7e011f44f86cbfb8d5a36590fcd7507b030',size:'2.5 GB',page:`${HF}/h94/IP-Adapter`,path:'resolve/main/models/image_encoder/model.safetensors',use:'Needed for referenced (consistent) characters.'},
  'bg-removal':{folder:'background_removal',file:'birefnet.safetensors',bytes:444473596,sha256:'9ab37426bf4de0567af6b5d21b16151357149139362e6e8992021b8ce356a154',size:'444 MB',page:`${HF}/Comfy-Org/BiRefNet`,path:'resolve/main/background_removal/birefnet.safetensors',use:'Used to cut out video frames. The Remove background button on still images keeps using the built-in matte.'},
};
/** The files Wanderer can install itself, with their fixed source. Custom nodes are code, so they stay manual. */
export const catalog=()=>Object.fromEntries(Object.entries(guides).filter(([,g])=>g.sha256).map(([id,g])=>[id,{folder:g.folder,file:g.file,bytes:g.bytes,sha256:g.sha256,url:`${g.page}/${g.path}`}]));
// POSIX single quoting, so a folder name can never be read as part of the command.
const quote=s=>`'${s.replaceAll("'","'\\''")}'`;

export function setupFor(id,folders={}){
  const g=guides[id];
  if(!g)return null;
  const folder=folders[g.folder]??null;
  const shown=folder??`ComfyUI/${g.folder==='custom_nodes'?'':'models/'}${g.folder}`;
  const url=g.path?`${g.page}/${g.path}`:null;
  const command=!folder?null:g.repo
    ?`git clone ${g.repo} ${quote(`${folder}/${g.repo.split('/').at(-1)}`)}`
    :`mkdir -p ${quote(folder)} && curl -L --fail -C - -o ${quote(`${folder}/${g.file}`)} ${quote(url)}`;
  return {use:g.use,folder:shown,file:g.file??null,size:g.size??null,page:g.page,url,command,
    after:g.after??'When the download finishes, press Re-check.'};
}
