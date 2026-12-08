import { spawn } from 'node:child_process';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { accessSync, constants } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter } from 'node:path';

const runnable=path=>{try{accessSync(path,constants.X_OK);return true;}catch{return false;}};
/** The `codex` command if it is on the PATH; otherwise the copy that ships inside the user's ChatGPT or Codex desktop app. */
export function codexBin({path=process.env.PATH??'',home=homedir(),exists=runnable,platform=process.platform}={}){
  if(path.split(delimiter).some(dir=>dir&&exists(join(dir,'codex'))))return 'codex';
  if(platform!=='darwin')return 'codex';
  const apps=['/Applications',join(home,'Applications')].flatMap(root=>['ChatGPT.app','Codex.app'].map(app=>join(root,app,'Contents/Resources/codex-cli/bin/codex')));
  return apps.find(exists)??'codex';
}

export class CreativeError extends Error {
  constructor(status,message,code='invalid'){super(message);this.status=status;this.code=code;}
}
// Continue validating independent siblings, but never save a partial plan.
export function collectValidation(issues,context,validate){
  try{return validate();}catch(error){
    if(!(error instanceof CreativeError)||error.status!==400)throw error;
    for(const message of error.issues??[error.message])if(issues.length<50)issues.push(context+': '+message);
    return null;
  }
}
export function throwValidation(issues){
  if(!issues.length)return;
  const error=new CreativeError(400,issues.length===1?issues[0]:issues.length+' validation issues:\n'+issues.join('\n'),'validation');
  error.issues=issues;
  throw error;
}
const invalid=(m)=>new CreativeError(400,m);
const unavailable=(m='Provider unavailable. Check its installation or connection.')=>new CreativeError(503,m,'unavailable');
const limit=()=>new CreativeError(429,'Provider reported a usage limit. Automatic retry is off.','limit');
const fail=(text='The provider did not return a usable result.')=>new CreativeError(502,text,'provider');
export const providers=['Codex','Claude Code','OpenRouter Free'];
const modelPattern=/^[a-z0-9][a-z0-9._:/-]{0,159}$/i;
const slugPattern=/^[a-z0-9_.:-]+\/[a-z0-9_.:-]+:free$/i;
const effortPattern=/^[a-z][a-z-]{0,19}$/;
const envBase=()=>Object.fromEntries(Object.entries(process.env).filter(([key])=>
  /^(PATH|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|USER|LOGNAME|LANG|LC_[A-Z]+|TMPDIR|TMP|TEMP|SYSTEMROOT|SystemRoot|XDG_(CONFIG|CACHE|DATA)_HOME)$/.test(key)));
const cliFailure=(message)=>/rate.?limit|quota|usage.?limit|too many requests|overloaded|\b429\b|out of credits/i.test(message)?limit():fail();
function safeProviderDetail(value){
  if(typeof value!=='string')return '';
  return value.replaceAll(process.env.HOME??'\u0000','~')
    .replace(/\b(?:sk|rk|ghp|github_pat)_[A-Za-z0-9_-]{12,}\b/gi,'[redacted credential]')
    .replace(/\b(?:bearer|authorization)\s+[^\s,;]+/gi,'[redacted credential]')
    .replace(/\b(?:api[_ -]?key)\s*[:=]\s*[^\s,;]+/gi,'[redacted credential]')
    .replace(/[\r\n\t]+/g,' ').replace(/\s+/g,' ').trim().slice(0,220);
}
function codexFailure({event,out='',err=''}={}){
  const serialized=[event?JSON.stringify(event):'',out,err].filter(Boolean).join('\n');
  if(/rate.?limit|quota|usage.?limit|too many requests|overloaded|\b429\b|out of credits/i.test(serialized))return limit();
  const events=[];
  if(event)events.push(event);
  for(const line of out.split(/\r?\n/)){
    try{const parsed=JSON.parse(line);if(parsed.type==='turn.failed'||parsed.type==='error')events.push(parsed);}catch{}
  }
  const candidates=events.flatMap(item=>[item.error?.message,item.error?.codexErrorInfo,item.error?.code,item.message])
    .filter(value=>typeof value==='string');
  const stderrLine=err.split(/\r?\n/).find(line=>/^(?:error|fatal):/i.test(line.trim()));
  const detail=safeProviderDetail(candidates[0]??stderrLine);
  console.error('[creative] Codex failed:',detail||'no failure reason was reported');
  return fail(detail?`Codex could not complete the request: ${detail}`:'Codex stopped before returning a plan. Check Codex sign-in and try again.');
}
// Says why Claude Code stopped, so a failed plan can be understood from Jobs. Home paths are shortened and the text is capped.
export function claudeFailure(source){
  const text=source?.type==='result'
    ?[source.subtype!=='success'?source.subtype:null,...(Array.isArray(source.errors)?source.errors:[]),typeof source.result==='string'&&source.is_error?source.result:null].filter(Boolean).join(': ')
    :String(source?.message??source??'');
  const whole=source?.type==='result'?JSON.stringify(source):text;
  const base=cliFailure(whole);
  if(base.code==='limit')return base;
  const reason=text.replaceAll(process.env.HOME??'\u0000','~').replace(/\s+/g,' ').trim().slice(0,220);
  console.error('[creative] Claude Code failed:',reason||'no reason given');
  return reason?fail(`Claude Code did not return a usable result (${reason}).`):base;
}
const n=(x)=>Number.isSafeInteger(x)&&x>=0?x:null;
function usage(input,output,reasoning){
  if([input,output,reasoning].every(x=>n(x)===null)) return null;
  return {input:n(input),output:n(output),reasoning:n(reasoning)};
}
function catalogRow(id,label,levels){
  if(typeof id!=='string'||!modelPattern.test(id))return null;
  return {id,label:typeof label==='string'?label.slice(0,130):id,
    reasoning:['default',...new Set(Array.isArray(levels)?levels.filter(x=>typeof x==='string'&&x!=='default'&&effortPattern.test(x)):[])]};
}

async function inScratch(fn){
  const dir=await mkdtemp(join(tmpdir(),'wanderer-plan-'));
  try{return await fn(dir);}finally{await rm(dir,{recursive:true,force:true});}
}
// Writing a whole plan with shots and sequences takes several minutes, and longer with higher reasoning. Three minutes cut
// good runs off, so a generation now gets twenty. It can be cancelled from Jobs at any time.
export const generationMinutes=20;
const generationMs=generationMinutes*60_000;
const tooSlow=name=>new CreativeError(504,`${name} was still writing after ${generationMinutes} minutes, so Wanderer stopped it. Nothing was saved. Ask for fewer shots per scene or a lower reasoning level, then try again.`,'timeout');

export function command(bin,args,{cwd,env,input='',signal,timeoutMs=generationMs,name='The provider',failure}){
  return new Promise((resolve,reject)=>{
    const timeout=AbortSignal.timeout(timeoutMs);
    const stop=signal?AbortSignal.any([signal,timeout]):timeout;
    const child=spawn(bin,args,{cwd,env,signal:stop,shell:false,stdio:['pipe','pipe','pipe']});
    let out='',err='',oversize=false;
    child.stdout.on('data',buf=>{
      if(out.length+buf.length>2_000_000){oversize=true;child.kill('SIGKILL');return;}
      out+=buf;
    });
    child.stderr.on('data',buf=>{if(err.length<16_000)err+=buf.toString().slice(0,16_000-err.length);});
    child.stdin.on('error',()=>{});
    child.once('error',error=>reject(timeout.aborted?tooSlow(name):error.code==='ENOENT'?unavailable(`Install ${bin.split('/').at(-1)}, or the ChatGPT desktop app for Codex, then try again.`):unavailable()));
    child.once('close',code=>code===0&&!oversize?resolve({out,err}):reject(timeout.aborted?tooSlow(name):failure?failure({out,err,code,oversize}):cliFailure(out.slice(0,16_000)+' '+err)));
    child.stdin.end(input);
  });
}
const codexGuards=['-c','approval_policy="never"','-c','sandbox_mode="read-only"','-c','web_search="disabled"',
  '-c','mcp_servers={}','-c','project_doc_max_bytes=0','-c','model_provider="openai"',
  '-c','shell_environment_policy.inherit="none"',
  ...['shell_tool','apps','plugins','hooks','image_generation','multi_agent_v2','browser_use','browser_use_external','in_app_browser','memories']
    .flatMap(feature=>['--disable',feature])];

async function readCodexCatalog(){
  return inScratch(cwd=>new Promise((resolve,reject)=>{
    const signal=AbortSignal.timeout(12_000);
    const child=spawn(codexBin(),[...codexGuards,'app-server','--listen','stdio://'],
      {cwd,env:envBase(),signal,shell:false,stdio:['pipe','pipe','ignore']});
    const lines=createInterface({input:child.stdout});
    let ended=false,cursor=null,page=0;
    const models=[];
    const done=(err)=>{if(ended)return;ended=true;lines.close();child.kill();err?reject(err):resolve(models);};
    const send=(v)=>{if(!ended)child.stdin.write(JSON.stringify(v)+'\n');};
    const next=()=>send({id:3,method:'model/list',params:{limit:100,includeHidden:false,...(cursor?{cursor}:{})}});
    child.stdin.on('error',()=>done(unavailable('Could not start Codex app-server.')));
    child.once('error',()=>done(unavailable('Install a supported Codex CLI and sign in with ChatGPT.')));
    child.once('exit',()=>done(unavailable('Codex app-server closed during capability discovery.')));
    lines.on('line',line=>{
      let v;try{v=JSON.parse(line);}catch{return;}
      if(v.error&&[1,2,3].includes(v.id))return done(unavailable('Codex did not provide supported capabilities.'));
      if(v.id===1){
        send({method:'initialized'});
        send({id:2,method:'account/read',params:{refreshToken:false}});
      }else if(v.id===2){
        if(!['chatgpt','chatgptAuthTokens'].includes(v.result?.account?.type))
          return done(unavailable('Use Codex signed in with ChatGPT. Wanderer does not use Codex API-key billing.'));
        next();
      }else if(v.id===3){
        const rows=v.result?.data;
        if(!Array.isArray(rows))return done(unavailable('Codex did not return a model catalog.'));
        for(const m of rows){
          if(m.hidden||!m.inputModalities?.includes('text'))continue;
          const row=catalogRow(m.model,m.displayName,m.supportedReasoningEfforts?.map(x=>x.reasoningEffort));
          // Marked only when pictures are known to be refused, so picture review can stop before sending.
          if(row&&!models.some(x=>x.id===row.id))models.push(m.inputModalities.includes('image')?row:{...row,textOnly:true});
        }
        cursor=v.result?.nextCursor;
        if(cursor&&++page<8)next();else done();
      }
    });
    send({id:1,method:'initialize',params:{clientInfo:{name:'wanderer',title:'Wanderer',version:'0.2.0'}}});
  }));
}
const extensions={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
async function codexGenerate(route,prompt,schema,maxOutput,signal,images=[]){
  return inScratch(async cwd=>{
    const shape=join(cwd,'plan.schema.json');
    await writeFile(shape,JSON.stringify(schema),{mode:0o600});
    const explicit=route.reasoning==='default'?[]:['-c',`model_reasoning_effort=${JSON.stringify(route.reasoning)}`];
    const attached=[];
    for(const [i,image] of images.entries()){
      const name=`picture${i+1}.${extensions[image.mime]}`;
      await copyFile(image.path,join(cwd,name));attached.push('--image='+name);
    }
    const {out}=await command(codexBin(),[...codexGuards,...explicit,
      'exec','--ignore-user-config','--json','--ephemeral','--skip-git-repo-check','--output-schema',shape,'--model',route.model,...attached,'-'],
      {cwd,env:envBase(),input:prompt,signal,name:'Codex',failure:codexFailure});
    let result,used=null;
    for(const line of out.split(/\r?\n/)){
      let e;try{e=JSON.parse(line);}catch{continue;}
      if(e.type==='turn.failed'||e.type==='error')throw codexFailure({event:e});
      if(e.type==='item.completed'&&e.item?.type==='agent_message')result=e.item.text;
      if(e.type==='turn.completed')used=usage(e.usage?.input_tokens,e.usage?.output_tokens,e.usage?.reasoning_tokens);
    }
    return {result,actualModel:null,actualReasoning:null,usage:used};
  });
}

const claudeOptions=(cwd,signal)=>({
  cwd,env:{...envBase(),DISABLE_TELEMETRY:'1',DISABLE_NONESSENTIAL_MODEL_CALLS:'1'},
  tools:[],settingSources:[],mcpServers:{},strictMcpConfig:true,persistSession:false,maxTurns:1,
  canUseTool:async()=>({behavior:'deny',message:'Wanderer planning is text-only.'}),abortController:signal,
});
async function sdk(){
  try{return await import('@anthropic-ai/claude-agent-sdk');}
  catch{throw unavailable('Install the optional Claude Agent SDK and sign in with Claude Code on this computer.');}
}
async function claudeCatalog(){
  return inScratch(async cwd=>{
    const {query}=await sdk();
    const ac=new AbortController(), timer=setTimeout(()=>ac.abort(),12_000);
    const stopped=new Promise(resolve=>ac.signal.addEventListener('abort',resolve,{once:true}));
    async function* empty(){await stopped;}
    let stream;
    try{
      stream=query({prompt:empty(),options:claudeOptions(cwd,ac)});
      const models=await stream.supportedModels();
      const exact=new Map();
      for(const m of models){
        const id=m.resolvedModel??m.value;
        if(typeof id!=='string'||!id.startsWith('claude-'))continue;
        const row=catalogRow(id,m.displayName,m.supportedEffortLevels);
        if(row&&!exact.has(id))exact.set(id,row);
      }
      return [...exact.values()];
    }catch{throw unavailable('Claude Code could not start capability discovery. Check your local sign-in.');}
    finally{clearTimeout(timer);ac.abort();stream?.close();}
  });
}
export const planTurns=4;
/** Pictures travel inside the message itself, so Claude needs no file or tool access. */
async function claudeMessage(prompt,images){
  if(!images.length)return prompt;
  const content=[];
  for(const image of images)content.push({type:'image',source:{type:'base64',media_type:image.mime,data:(await readFile(image.path)).toString('base64')}});
  content.push({type:'text',text:prompt});
  return (async function*(){yield {type:'user',message:{role:'user',content},parent_tool_use_id:null,session_id:''};})();
}
async function claudeGenerate(route,prompt,schema,maxOutput,signal,images=[]){
  return inScratch(async cwd=>{
    const {query}=await sdk();
    const ac=new AbortController();
    const deadline=AbortSignal.timeout(generationMs);
    const stop=AbortSignal.any([signal,deadline]);
    const abort=()=>ac.abort();
    if(stop.aborted)abort();else stop.addEventListener('abort',abort,{once:true});
    let stream, model=null;
    try{
      // Structured output needs more than one turn: the model submits the plan through an internal tool and may have to correct it.
      // Tools stay disabled, so the extra turns cannot read, write or browse anything.
      stream=query({prompt:await claudeMessage(prompt,images),options:{...claudeOptions(cwd,ac),maxTurns:planTurns,model:route.model,
        ...(route.reasoning==='default'?{}:{effort:route.reasoning}),
        outputFormat:{type:'json_schema',schema}}});
      for await(const e of stream){
        if(e.type==='system'&&e.subtype==='init'&&typeof e.model==='string')model=e.model;
        if(e.type==='result'){
          if(e.subtype!=='success'||e.is_error)throw claudeFailure(e);
          if(model&&model!==route.model)throw fail('Claude Code reported a different model; the result was not saved.');
          const uses=e.usage;
          return {result:e.structured_output??e.result,actualModel:model,actualReasoning:null,
            usage:usage(uses?.input_tokens,uses?.output_tokens,null)};
        }
      }
      if(deadline.aborted&&!signal.aborted)throw tooSlow('Claude Code');
      throw fail();
    }catch(e){throw deadline.aborted&&!signal.aborted?tooSlow('Claude Code'):e instanceof CreativeError?e:claudeFailure(e);}
    finally{stop.removeEventListener('abort',abort);stream?.close();}
  });
}

const priceZero=(x)=>x===0||(typeof x==='string'&&/^\+?0+(?:\.0+)?(?:e[+-]?\d+)?$/i.test(x));
export function isVerifiedPrice(p,{freeTextVariant=false}={}){
  // The live :free text catalog and endpoint records may omit non-applicable request/image prices.
  // Keep both token prices explicit, reject every nonzero or unknown value that is present,
  // and use the sparse form only on an independently verified exact :free variant.
  const required=freeTextVariant?['prompt','completion']:['prompt','completion','request','image'];
  return !!p&&typeof p==='object'&&!Array.isArray(p)&&required.every(k=>Object.hasOwn(p,k)&&priceZero(p[k]))
    &&Object.values(p).every(priceZero);
}
const routerUrl='https://openrouter.ai/api/v1';
async function routerRequest(fetcher,path,{body,key,signal}={}){
  const stop=AbortSignal.timeout(body?generationMs:15_000);
  let res;
  try{res=await fetcher(routerUrl+path,{method:body?'POST':'GET',redirect:'error',
    headers:{accept:'application/json',...(key?{authorization:'Bearer '+key}:{}),...(body?{'content-type':'application/json'}:{})},
    body:body?JSON.stringify(body):undefined,signal:signal?AbortSignal.any([signal,stop]):stop});}
  catch{if(body&&stop.aborted)throw tooSlow('OpenRouter');throw unavailable('Could not reach OpenRouter. Nothing was retried.');}
  if(res.status===429)throw limit();
  if(!res.ok)throw unavailable(res.status===401?'OpenRouter rejected its server-side key.':'OpenRouter did not confirm model availability or price.');
  if(!res.body)throw fail();
  let bytes=0;
  const chunks=[];
  for await(const chunk of res.body){
    bytes+=chunk.length;
    if(bytes>6_000_000)throw fail('Provider payload exceeds the safe limit.');
    chunks.push(chunk);
  }
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw fail();}
}
async function routerCatalog(fetcher){
  const data=await routerRequest(fetcher,'/models');
  if(!Array.isArray(data.data))throw unavailable('OpenRouter did not return a model catalog.');
  return data.data.filter(m=>typeof m.id==='string'&&slugPattern.test(m.id)&&isVerifiedPrice(m.pricing,{freeTextVariant:true})&&
    m.architecture?.input_modalities?.includes('text')&&m.architecture?.output_modalities?.includes('text')&&
    m.supported_parameters?.includes('structured_outputs')).map(m=>catalogRow(m.id,m.name,[])).filter(Boolean);
}
async function routerGenerate(fetcher,getKey,route,prompt,schema,maxOutput,signal,images=[]){
  if(images.length)throw invalid('OpenRouter Free cannot review pictures yet. Choose Codex or Claude Code for Quality review.');
  if(!slugPattern.test(route.model)||route.reasoning!=='default')throw invalid('Select a verified OpenRouter Free model and provider-default reasoning.');
  const key=getKey();
  if(!key)throw unavailable('Set OPENROUTER_API_KEY on the local Wanderer server.');
  const list=await routerCatalog(fetcher);
  if(!list.some(m=>m.id===route.model))throw unavailable('The selected model is no longer listed as free.');
  const path=route.model.split('/').map(encodeURIComponent).join('/');
  const routes=await routerRequest(fetcher,`/models/${path}/endpoints`,{signal});
  if(routes.data?.id!==route.model)throw unavailable('OpenRouter could not verify this exact model.');
  const endpoints=routes.data?.endpoints;
  if(!Array.isArray(endpoints))throw unavailable('OpenRouter did not return endpoints.');
  const endpoint=endpoints.find(e=>e.model_id===route.model&&typeof e.tag==='string'&&/^[a-z0-9][a-z0-9_-]{0,60}(?:\/[a-z0-9][a-z0-9_-]{0,60})?$/i.test(e.tag)&&
    isVerifiedPrice(e.pricing,{freeTextVariant:true})&&e.supported_parameters?.includes('structured_outputs')&&
    (maxOutput==null||(typeof e.max_completion_tokens==='number'&&e.max_completion_tokens>=maxOutput)));
  if(!endpoint)throw unavailable('No endpoint has verified zero pricing and the required structured-output capability.');
  const response=await routerRequest(fetcher,'/chat/completions',{key,signal,body:{
    model:route.model,messages:[{role:'user',content:prompt}],...(maxOutput==null?{}:{max_tokens:maxOutput}),
    response_format:{type:'json_schema',json_schema:{name:'wanderer_plan',strict:true,schema}},
    provider:{only:[endpoint.tag],allow_fallbacks:false,require_parameters:true,max_price:{prompt:0,completion:0,request:0,image:0}},
  }});
  if(response.error)throw cliFailure(JSON.stringify(response.error));
  if(response.model!==route.model)throw fail('OpenRouter reported a different or missing model; the result was not saved.');
  const result=response.choices?.[0];
  if(result?.finish_reason!=='stop')throw fail('Provider stopped without a complete plan.');
  return {result:result.message?.content,actualModel:response.model,actualReasoning:null,
    usage:usage(response.usage?.prompt_tokens,response.usage?.completion_tokens,response.usage?.completion_tokens_details?.reasoning_tokens)};
}
// Starts the provider's own browser sign-in (the CLI opens it). Wanderer never sees credentials.
function startSignIn(bin,args,missing){
  return new Promise((resolve,reject)=>{
    const child=spawn(bin,args,{env:envBase(),shell:false,detached:true,stdio:'ignore'});
    const timer=setTimeout(()=>{child.unref();resolve();},1500);
    child.once('error',()=>{clearTimeout(timer);reject(unavailable(missing));});
    child.once('exit',code=>{clearTimeout(timer);code===0?resolve():reject(unavailable('Sign-in did not start. Run it from a terminal instead.'));});
  });
}
export function createProviders({fetcher=fetch,getKey=()=>process.env.OPENROUTER_API_KEY}={}){
  return {
    Codex:{catalog:readCodexCatalog,generate:codexGenerate,
      signIn:()=>startSignIn(codexBin(),['login'],'Install a supported Codex CLI first (the codex command was not found).')},
    'Claude Code':{catalog:claudeCatalog,generate:claudeGenerate,
      signIn:()=>startSignIn('claude',['auth','login'],'Install Claude Code first (the claude command was not found).')},
    'OpenRouter Free':{
      catalog:()=>routerCatalog(fetcher),
      connect:async(candidate)=>{
        const key=candidate??getKey();
        if(!key)throw unavailable('Set OPENROUTER_API_KEY on the local Wanderer server.');
        const result=await routerRequest(fetcher,'/key',{key});
        if(!result?.data||typeof result.data!=='object')throw unavailable('OpenRouter did not confirm this API key.');
        if(result.data.is_management_key===true||result.data.is_provisioning_key===true)
          throw invalid('Use a regular OpenRouter API key, not a management key.');
      },
      generate:(...args)=>routerGenerate(fetcher,getKey,...args),
    },
  };
}

// The message names the rejected value and the options, so a bad reference is visible without reading the plan.
export function referenceError(name,value,values,context=''){const shown=values.slice(0,12).map(String);return new CreativeError(400,`Invalid ${name}${value===undefined?'':` "${String(value).slice(0,80)}"`}${context?' in '+context:''}.${shown.length?` Allowed: ${shown.join(', ')}${values.length>12?', …':''}.`:' No registered options exist.'}`,'validation');}
