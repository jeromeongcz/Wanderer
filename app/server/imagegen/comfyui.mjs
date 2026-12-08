import {discoverRegistry} from './registry.mjs';
import {poseModel} from './workflow.mjs';
import { models } from './workflow.mjs';

export class ImageGenError extends Error{
  constructor(status,message,code='failed'){super(message);this.name='ImageGenError';this.status=status;this.code=code;}
}
const wait=(ms,signal)=>new Promise((ok,fail)=>{
  if(signal?.aborted)return fail(signal.reason??new Error('Aborted'));
  const t=setTimeout(ok,ms);
  signal?.addEventListener('abort',()=>{clearTimeout(t);fail(signal.reason??new Error('Aborted'));},{once:true});
});

/** Only the user's own computer is allowed: Wanderer never talks to a remote ComfyUI. */
export function loopbackUrl(value){
  let url;
  try{url=new URL(String(value));}catch{throw new ImageGenError(400,'Enter the ComfyUI address, for example http://127.0.0.1:8188.','bad_url');}
  if(url.protocol!=='http:')throw new ImageGenError(400,'The ComfyUI address must start with http://.','bad_url');
  if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw new ImageGenError(400,'Wanderer only connects to ComfyUI on this computer (127.0.0.1 or localhost).','bad_url');
  if(url.username||url.password)throw new ImageGenError(400,'The ComfyUI address cannot contain a user name or password.','bad_url');
  return url.origin;
}

export function createComfyClient({baseUrl='http://127.0.0.1:8188',fetchImpl=fetch,WebSocketImpl=globalThis.WebSocket,timeoutMs=8000,pollMs=1500}={}){
  const base=loopbackUrl(baseUrl);
  async function call(path,{method='GET',body,form,json=true,signal,limit=8*1024*1024,timeout=timeoutMs}={}){
    let response;
    try{
      response=await fetchImpl(base+path,{method,redirect:'error',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(timeout)]):AbortSignal.timeout(timeout),
        ...(form?{body:form}:body===undefined?{}:{headers:{'content-type':'application/json'},body:JSON.stringify(body)})});
    }catch(e){
      throw new ImageGenError(503,`ComfyUI is not reachable at ${base}. Start ComfyUI and try again.`,'unreachable');
    }
    const declared=Number(response.headers.get('content-length')??0);
    if(declared>limit)throw new ImageGenError(502,'ComfyUI returned a response larger than allowed.','too_large');
    const bytes=Buffer.from(await response.arrayBuffer());
    if(bytes.length>limit)throw new ImageGenError(502,'ComfyUI returned a response larger than allowed.','too_large');
    if(!json)return {status:response.status,ok:response.ok,bytes};
    let data=null;
    if(bytes.length){try{data=JSON.parse(bytes.toString('utf8'));}catch{data=null;}}
    return {status:response.status,ok:response.ok,data};
  }

  async function health(){
    const r=await call('/system_stats');
    if(!r.ok||!r.data?.system)throw new ImageGenError(502,'That address answered, but it does not look like ComfyUI.','not_comfyui');
    const s=r.data.system;
    return {version:s.comfyui_version??'unknown',ramFree:s.ram_free??null,ramTotal:s.ram_total??null,
      device:r.data.devices?.[0]?.name??null};
  }
  /** Installed checkpoints, mapped to the two supported models. Anything else is ignored. */
  async function checkpoints(){
    const r=await call('/object_info/CheckpointLoaderSimple');
    const names=r.data?.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0];
    if(!r.ok||!Array.isArray(names))throw new ImageGenError(502,'ComfyUI did not list its checkpoints.','no_models');
    const found={};
    const folders=await folderLists();
    const registry=await discoverRegistry(names,folders.checkpoints??[]);
    for(const r of registry)if(r.compatible){found[r.filename]=r.filename;found[r.id]??=r.filename;}
    return {all:names.length,...found,registry};
  }
  /** What ComfyUI has beyond the two checkpoints, for the Settings system check. Read-only; nothing is installed or changed. */
  async function extras(){
    const info=async node=>{const r=await call(`/object_info/${node}`);return r.ok&&r.data?.[node]?r.data[node]:null;};
    // ComfyUI describes a list either as [[names]] or, for newer nodes, as ['COMBO',{options:[names]}].
    const options=(d,key)=>{const spec=d?.input?.required?.[key],o=spec?.[0]==='COMBO'?spec[1]?.options:spec?.[0];return Array.isArray(o)?o.filter(x=>typeof x==='string'):[];};
    const [ipNode,clipNode,rmNode,advanced,load,control,pose,inpaint,apply,remove,maskImage,encode,scale]=await Promise.all(['IPAdapterModelLoader','CLIPVisionLoader','LoadBackgroundRemovalModel',
      'IPAdapterAdvanced','LoadImage','ControlNetLoader','OpenposePreprocessor','VAEEncodeForInpaint','ControlNetApplyAdvanced','RemoveBackground','MaskToImage','VAEEncode','ImageScale'].map(info));
    const [ipFiles,clipFiles,rmFiles]=[options(ipNode,'ipadapter_file'),options(clipNode,'clip_name'),options(rmNode,'bg_removal_name')];
    return {separateStyleReference:options(advanced,'weight_type').includes('style transfer'),imageToImage:!!load&&!!encode&&!!scale,inpaintGraph:!!load&&!!inpaint&&!!scale,ipadapterNode:!!ipNode,referenceNodes:!!ipNode&&!!clipNode&&!!advanced&&!!load,controlNode:!!control,poseNode:!!pose,poseGraph:!!control&&!!apply&&!!load,
      poseModel:options(control,'control_net_name').find(poseModel)??null,matteGraph:!!rmNode&&!!remove&&!!maskImage&&!!load,inpaintNode:!!inpaint,ipadapterModel:ipFiles.find(n=>/ip-adapter-plus_sdxl_vit-h/i.test(n))??null,
      clipVision:clipFiles.find(n=>/CLIP-ViT-H-14-laion2B/i.test(n))??null,bgRemovalNode:!!rmNode,bgRemovalModel:rmFiles[0]??null};
  }
  /** Where ComfyUI itself looks for each kind of file, as lists of absolute folders. */
  async function folderLists(){
    const r=await call('/internal/folder_paths').catch(()=>null);
    const out={};
    for(const [k,v] of Object.entries(r?.ok&&r.data&&typeof r.data==='object'?r.data:{})){
      const list=(Array.isArray(v)?v:[]).filter(x=>typeof x==='string'&&/^(\/|[A-Za-z]:\\)[^\0\r\n]{1,400}$/.test(x));
      if(list.length)out[k]=list;
    }
    return out;
  }
  async function uploadReference(bytes,mime,name,signal){
    const form=new FormData();
    form.append('image',new Blob([bytes],{type:mime}),name);
    form.append('type','temp');form.append('overwrite','false');
    const r=await call('/upload/image',{method:'POST',form,signal,timeout:30_000,limit:32_768});
    if(!r.ok||r.data?.type!=='temp'||r.data?.name!==name||r.data?.subfolder)throw new ImageGenError(502,'ComfyUI did not accept the temporary reference image.','reference-upload');
    return name+' [temp]';
  }
  /** The server accepts a client-chosen UUID, so Wanderer always knows which job is its own. */
  async function submit({workflow,promptId,clientId}){
    const r=await call('/prompt',{method:'POST',body:{prompt:workflow,prompt_id:promptId,client_id:clientId}});
    if(!r.ok){
      const detail=r.data?.error?.message??r.data?.error??'ComfyUI rejected the workflow.';
      const nodes=Object.values(r.data?.node_errors??{}).flatMap(n=>(n.errors??[]).map(e=>e.message)).slice(0,2).join(' ');
      throw new ImageGenError(r.status===400?400:502,`ComfyUI rejected the image request: ${String(detail).slice(0,160)} ${nodes}`.trim(),'rejected');
    }
    if(r.data?.prompt_id!==promptId)throw new ImageGenError(502,'ComfyUI returned an unexpected job id.','bad_id');
    return {promptId};
  }
  /** pending | in_progress | completed | failed | cancelled, or null when ComfyUI does not know the id. */
  async function job(promptId){
    const r=await call(`/api/jobs/${encodeURIComponent(promptId)}`);
    if(r.ok&&r.data?.status)return r.data.status;
    if(r.status===404&&r.data?.error==='Job not found')return null;
    // Older ComfyUI without /api/jobs: derive the state from the queue and history.
    const q=await call('/queue');
    const inQueue=(list)=>Array.isArray(list)&&list.some(item=>item?.[1]===promptId);
    if(inQueue(q.data?.queue_running))return 'in_progress';
    if(inQueue(q.data?.queue_pending))return 'pending';
    const h=await call(`/history/${encodeURIComponent(promptId)}`);
    const entry=h.data?.[promptId];
    if(!entry)return null;
    return entry.status?.status_str==='error'?'failed':entry.status?.completed===false?'cancelled':'completed';
  }
  /** Image references and any error text from the finished job. */
  async function result(promptId){
    // ComfyUI announces success just before it records the outputs, so a missing record is asked for again briefly.
    let entry;
    for(let attempt=0;;attempt++){
      entry=(await call(`/history/${encodeURIComponent(promptId)}`)).data?.[promptId];
      if(entry||attempt>=20)break;
      await wait(250);
    }
    if(!entry)return {images:[],error:null};
    const images=Object.values(entry.outputs??{}).flatMap(o=>o.images??[]);
    const failure=(entry.status?.messages??[]).find(m=>m?.[0]==='execution_error')?.[1];
    return {images,error:failure?.exception_message??null};
  }
  async function fetchImage(ref){
    if(!ref||typeof ref.filename!=='string'||!/^[\w .()\-]+\.png$/i.test(ref.filename))throw new ImageGenError(502,'ComfyUI returned an unexpected file name.','bad_file');
    const type=['temp','output','input'].includes(ref.type)?ref.type:'temp';
    const query=new URLSearchParams({filename:ref.filename,subfolder:typeof ref.subfolder==='string'?ref.subfolder:'',type});
    const r=await call('/view?'+query,{json:false,limit:64*1024*1024,timeout:60_000});
    if(!r.ok)throw new ImageGenError(502,'The generated image is no longer available in ComfyUI. Generate it again.','image_gone');
    return r.bytes;
  }
  /**
   * Cancel one of Wanderer's own jobs. Uses the targeted cancel (ComfyUI v0.43+), or confirms ownership in the queue first.
   * It never calls the global interrupt: if ownership cannot be confirmed it does nothing and says so.
   */
  async function cancel(promptId){
    const direct=await call(`/api/jobs/${encodeURIComponent(promptId)}/cancel`,{method:'POST',body:{}});
    if(direct.ok&&typeof direct.data?.cancelled==='boolean')return {cancelled:direct.data.cancelled,confirmed:true};
    const q=await call('/queue');
    const running=(q.data?.queue_running??[]).some(item=>item?.[1]===promptId);
    const pending=(q.data?.queue_pending??[]).some(item=>item?.[1]===promptId);
    if(pending){await call('/queue',{method:'POST',body:{delete:[promptId]}});return {cancelled:true,confirmed:true};}
    if(running){
      const r=await call('/interrupt',{method:'POST',body:{prompt_id:promptId}});
      if(r.ok)return {cancelled:true,confirmed:true};
    }
    const state=await job(promptId).catch(()=>null);
    if(state===null||['completed','failed','cancelled'].includes(state))return {cancelled:false,confirmed:true};
    return {cancelled:false,confirmed:false};
  }
  /**
   * Open the progress channel. Do this BEFORE submitting a job, otherwise early progress events are missed.
   * `opened` resolves true when the WebSocket connected (false means progress will come from polling only).
   */
  function listen({promptId,clientId,onProgress=()=>{}}){
    const handle={finished:null,opened:Promise.resolve(false),close(){try{socket?.close();}catch{/* already closed */}}};
    let socket;
    const settle=(state,error=null)=>{if(!handle.finished)handle.finished={status:state,error};};
    if(WebSocketImpl){
      try{
        socket=new WebSocketImpl(base.replace(/^http/,'ws')+'/ws?clientId='+encodeURIComponent(clientId));
        handle.opened=new Promise(ok=>{
          socket.addEventListener('open',()=>ok(true),{once:true});
          socket.addEventListener('error',()=>ok(false),{once:true});
          setTimeout(()=>ok(false),1500);
        });
        socket.addEventListener('message',event=>{
          if(typeof event.data!=='string')return;
          let m;try{m=JSON.parse(event.data);}catch{return;}
          const d=m.data??{};
          if(d.prompt_id&&d.prompt_id!==promptId)return;
          if(m.type==='progress'&&Number.isFinite(d.value)&&Number.isFinite(d.max))onProgress(d.value,d.max);
          else if(m.type==='execution_success')settle('completed');
          else if(m.type==='execution_error')settle('failed',d.exception_message??'ComfyUI reported an error.');
          else if(m.type==='execution_interrupted')settle('cancelled');
        });
        socket.addEventListener('error',()=>{});
      }catch{socket=undefined;}
    }
    return handle;
  }
  /**
   * Follow one job until it ends. Real sampling progress comes from the WebSocket; polling confirms the final state
   * and is the only source when no WebSocket is available (progress then stays unknown instead of being invented).
   */
  async function watch({promptId,clientId,signal,onProgress=()=>{},listener=null}){
    const channel=listener??listen({promptId,clientId,onProgress});
    let failures=0;
    try{
      for(;;){
        signal?.throwIfAborted();
        if(channel.finished)break;
        try{
          const state=await job(promptId);
          failures=0;
          if(['completed','failed','cancelled'].includes(state)&&!channel.finished)channel.finished={status:state,error:null};
          else if(state===null)throw new ImageGenError(404,'ComfyUI no longer knows this image job.','job_lost');
        }catch(e){
          if(e instanceof ImageGenError&&e.code==='job_lost')throw e;
          if(++failures>=5)throw new ImageGenError(503,'The connection to ComfyUI was lost.','unreachable');
        }
        if(channel.finished)break;
        await wait(pollMs,signal);
      }
    }finally{if(!listener)channel.close();}
    return channel.finished;
  }
  return {base,health,checkpoints,folderLists,extras,uploadReference,submit,job,result,fetchImage,cancel,listen,watch};
}
