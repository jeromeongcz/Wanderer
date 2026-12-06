import {sequenceLayerFrames} from '../../shared/sequence-frame.ts';
import { spawn } from 'node:child_process';
import { cp,link,writeFile,mkdir,stat } from 'node:fs/promises';
import { join,dirname,resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { CreativeError } from '../creative/providers.mjs';
import { qcArgs, qualityReport } from './quality.mjs';
import { nativeAudio } from '../audio/native-track.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../../..');
const cli=join(root,'node_modules','hyperframes','dist','cli.js');
const gsap=join(root,'node_modules','gsap','dist','gsap.min.js');
const fail=(m)=>new CreativeError(422,m,'render');
const env=()=>Object.fromEntries(Object.entries(process.env).filter(([key])=>
  /^(PATH|HOME|USER|LANG|LC_[A-Z]+|TMPDIR|TEMP|SystemRoot|DISPLAY|XDG_RUNTIME_DIR|HYPERFRAMES_(BROWSER|FFMPEG|FFPROBE)_PATH)$/.test(key)));

export function operation(bin,args,{cwd,signal,onLine,environment=env(),timeout=30*60_000,withLog=false}={}){
  return new Promise((resolve,reject)=>{
    const controller=AbortSignal.timeout(timeout);
    const stop=signal?AbortSignal.any([signal,controller]):controller;
    if(stop.aborted){reject(fail('Rendering cancelled.'));return;}
    const group=process.platform!=='win32';
    const p=spawn(bin,args,{cwd,env:environment,detached:group,shell:false,stdio:['ignore','pipe','pipe']});
    let buf='',out='', lines='',timer;
    const logLimit=withLog?100_000:3_000;
    const terminate=sig=>{try{if(p.pid){if(group)process.kill(-p.pid,sig);else p.kill(sig);}}catch{/* already exited */}};
    const abort=()=>{terminate('SIGTERM');timer=setTimeout(()=>terminate('SIGKILL'),2500);timer.unref();};
    stop.addEventListener('abort',abort,{once:true});
    p.stdout.on('data',data=>{
      buf+=data;
      if(out.length<1_000_000)out+=data;
      let i;while((i=buf.indexOf('\n'))>=0){onLine?.(buf.slice(0,i));buf=buf.slice(i+1);}
      if(buf.length>200_000)buf='';
    });
    p.stderr.on('data',data=>{if(lines.length<logLimit)lines+=data.toString().slice(0,logLimit-lines.length);});
    p.once('error',()=>{stop.removeEventListener('abort',abort);clearTimeout(timer);reject(fail('Install the local HyperFrames prerequisites (Chromium and FFmpeg/FFprobe).'));});
    p.once('close',code=>{
      stop.removeEventListener('abort',abort);clearTimeout(timer);
      if(stop.aborted)reject(fail(signal?.aborted?'Rendering cancelled.':'Local export exceeded its time limit.'));
      else if(code===0)resolve(withLog?{out,log:lines}:out);
      else if(/browser|chrome|chromium/i.test(out+lines))reject(fail('HyperFrames could not use Chromium. Check HYPERFRAMES_BROWSER_PATH on the server.'));
      else reject(fail('Native HyperFrames or media validation did not finish. Verify that local media is playable and within scene timing.'));
    });
  });
}
const formatPath=(name,override)=>process.env['HYPERFRAMES_'+override+'_PATH']||name;
export async function probe(path,signal){
  const output=await operation(formatPath('ffprobe','FFPROBE'),['-v','error','-show_streams','-show_format','-of','json',path],
    {signal,timeout:15_000});
  try {return JSON.parse(output);}catch{throw fail('Media metadata is unreadable.');}
}
export const dimensions=(format,resolution)=>{
  const size=resolution==='720p'?720:1080;
  if(format==='1:1')return [size,size];
  const long=Math.round(size*16/9);
  return format==='9:16'?[size,long]:[long,size];
};
const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','video/mp4':'mp4','video/webm':'webm','audio/wav':'wav','audio/mpeg':'mp3'};
const sec=(n)=>n.toFixed(6);
const roundFrames=(n,fps)=>Math.max(1,Math.round(n*fps));
export function makeTimeline(scenes,fps){
  let startFrames=0;
  const timeline=scenes.map(s=>{
    const frames=roundFrames(s.seconds,fps);
    const result={...s,start:startFrames/fps,seconds:frames/fps,frames};startFrames+=frames;return result;
  });
  return {timeline,frames:startFrames,duration:startFrames/fps};
}
const timeStamp=(seconds)=>{
  const t=Math.max(0,Math.round(seconds*1000)),pad=(n,w)=>String(n).padStart(w,'0');
  return `${pad(Math.floor(t/3_600_000),2)}:${pad(Math.floor(t/60_000)%60,2)}:${pad(Math.floor(t/1000)%60,2)},${pad(t%1000,3)}`;
};
export function subtitleFile(timeline){
  const cues=[];
  for(const s of timeline){
    if(s.sequence){
      for(const c of s.sequence.cues)if(c.text.trim()&&c.end>c.start)cues.push({start:s.start+c.start,end:s.start+c.end,text:c.text.replace(/[<>\r\n]/g,' ').trim()});
      continue;
    }
    const snd=s.sound,voice=snd?.tracks.find(t=>t.slot==='voice');
    if(!snd?.spec.captions||!voice)continue;
    for(const c of voice.captions){
      const start=Math.min(s.seconds,Math.max(0,c.start+snd.spec.voiceOffset));
      const end=Math.min(s.seconds,Math.max(start,c.end+snd.spec.voiceOffset));
      const text=c.text.replace(/[<>\r\n]/g,' ').trim();
      if(text&&end-start>.025)cues.push({start:s.start+start,end:s.start+end,text});
    }
  }
  return cues.map((c,i)=>`${i+1}\n${timeStamp(c.start)} --> ${timeStamp(c.end)}\n${c.text}\n`).join('\n');
}

export async function renderNative(snapshot,{dir,media,signal,progress}){
  const before=performance.now();
  const [w,h]=dimensions(snapshot.format,snapshot.options.resolution);
  const fps=snapshot.options.fps;
  progress('Reading scene media');
  await cp(gsap,join(dir,'gsap.js'));
  await mkdir(join(dir,'media'),{recursive:true});
  const files=new Map();let references=0;
  const stage=async(a,name)=>{
    if(!a||!ext[a.mime])throw fail('Unsupported media in the selected project.');
    references++;
    const original=join(media,a.id),meta=await stat(original,{bigint:true});
    const key=meta.ino>0?`${meta.dev}:${meta.ino}:${a.mime}`:a.id;
    if(files.has(key))return files.get(key);
    const file=`media/${name}.${ext[a.mime]}`;
    try{await link(original,join(dir,file));}catch(e){
      if(e.code!=='EXDEV')throw e;
      await cp(original,join(dir,file));
    }
    files.set(key,file);return file;
  };
  const scenes=[];
  for(let i=0;i<snapshot.scenes.length;i++){
    signal.throwIfAborted();
    const s=snapshot.scenes[i],prefix='s'+i;
    const shot={seconds:s.seconds,kind:s.asset?.mime.startsWith('video/')?'video':'raster',art:{},cast:[],foreground:[],
      mediaStart:s.mediaStart??0,motion:{...s.motion,seconds:s.seconds},sound:s.sound?structuredClone(s.sound):undefined};
    if(s.sequence){
      shot.kind='sequence';shot.sequence=structuredClone(s.sequence);
      for(const [j,l] of shot.sequence.layers.entries())for(const [k,f] of sequenceLayerFrames(l).entries()){
        f.src=await stage(f.asset,prefix+'-seq-'+j+'-'+k);delete f.asset;
      }
      for(const [j,t] of shot.sequence.audio.entries()){
        t.src=await stage(t.asset,prefix+'-seq-audio-'+j);delete t.asset;
      }
    }
    if(s.asset){
      const src=await stage(s.asset,prefix+'-main');
      if(shot.kind==='video'){
        const meta=await probe(join(dir,src),signal);
        const pic=meta.streams?.find(x=>x.codec_type==='video');
        const duration=Number(pic?.duration??meta.format?.duration);
        if(!pic||!Number.isFinite(duration)||duration<=0)throw fail('A scene clip is invalid.');
        if(!s.fixedLength)shot.seconds=Math.min(60,Math.floor(duration*fps)/fps);
        if(shot.mediaStart+shot.seconds>duration+1/fps)throw fail('A source clip is shorter than its planned scene. Trim the scene or use a longer clip.');
        shot.art.video=src;
      }else shot.art.background=src;
    }
    if(shot.kind==='raster'){
      for(const [j,layer] of s.layers.entries()){
        const src=await stage(layer.asset,prefix+'-layer'+j);
        if(layer.role==='Foreground layer')shot.foreground.push(src);
        if(layer.role==='Character'||layer.role==='Object')shot.cast.push({id:layer.id,src});
      }
    }
    if(shot.sound){
      for(const [j,t] of shot.sound.tracks.entries()){
        t.src=await stage(t.asset,prefix+'-audio'+j);
        if(t.duration===null){
          const meta=await probe(join(dir,t.src),signal);
          const base=meta.streams?.find(x=>x.codec_type==='audio');
          const d=Number(base?.duration??meta.format?.duration);
          if(!base||!Number.isFinite(d)||d<=0)throw fail('An attached audio track is unreadable.');
          t.duration=d;
        }
        delete t.asset;
      }
    }
    scenes.push(shot);
  }
  const timed=makeTimeline(scenes,fps);
  if(timed.duration>600)throw fail('Export up to 10 minutes at a time.');
  const subtitles=snapshot.options.captions!=='off'?subtitleFile(timed.timeline):'';
  const captionCount=(subtitles.match(/ --> /g)||[]).length;
  const srt=snapshot.options.captions==='srt'?subtitles:null;
  for(const s of timed.timeline){
    s.motion.seconds=s.seconds;
    if(s.sound&&snapshot.options.captions!=='embedded')s.sound.spec.captions=false;
  }
  progress('Packaging native HyperFrames');
  const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:`
    import {drawMotion} from './app/shared/draw-motion.ts';
    import {drawSequence,sequenceLayerFrames} from './app/shared/sequence-frame.ts';
    import {drawEffects} from './app/shared/draw-effects.ts';
    import type {FrameAssets} from './app/shared/draw-motion.ts';
    const canvas=document.getElementById('preview') as HTMLCanvasElement;
    const ctx=canvas.getContext('2d')!;
    const sceneData=${JSON.stringify(timed.timeline)};
    const images=new Map<string,Promise<HTMLImageElement>>();
    const read=(url:string)=>{
      if(!images.has(url))images.set(url,new Promise<HTMLImageElement>((ok,fail)=>{
        const img=new Image();img.onload=()=>ok(img);img.onerror=()=>fail(new Error('Required scene image is unavailable.'));img.src=url;
      }));
      return images.get(url)!;
    };
    const loaded=await Promise.all(sceneData.map(async s=>{
      const out:FrameAssets={subjects:new Map(),foreground:[],sound:s.sound};
      if(s.art.background)out.background=await read(s.art.background);
      for(const x of s.cast)out.subjects.set(x.id,await read(x.src));
      for(const x of s.foreground)out.foreground.push(await read(x));
      return out;
    }));
    const sequenceImages=new Map<string,HTMLImageElement>();
    await Promise.all(sceneData.flatMap(s=>(s.sequence?.layers??[]).flatMap(l=>sequenceLayerFrames(l).map(async f=>{sequenceImages.set(f.src,await read(f.src));}))));
    const clock={t:0};
    function frame(){
      const t=Math.max(0,Math.min(clock.t,${timed.duration}-1e-6));
      const index=Math.max(0,sceneData.findLastIndex(s=>t+1e-7>=s.start));
      const s=sceneData[index],q=t-s.start;
      ctx.clearRect(0,0,${w},${h});
      if(s.kind==='sequence'&&s.sequence){
        drawSequence(ctx,${w},${h},s.sequence,sequenceImages,q);
        if(${JSON.stringify(snapshot.options.captions)}==='embedded'){
          const text=s.sequence.cues.filter(c=>q>=c.start&&q<c.end).map(c=>c.text).join(' · ');
          if(text){
            const font=Math.round(${h}*.035);ctx.font='600 '+font+'px sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
            const maxW=${w}*.92, capW=Math.min(maxW,ctx.measureText(text).width+font*1.2);
            const y=${h}*.90;ctx.fillStyle='rgba(0,0,0,.72)';ctx.fillRect((${w}-capW)/2,y-font*.8,capW,font*1.6);
            ctx.fillStyle='#f8f8f5';ctx.fillText(text,${w}/2,y,maxW-font);
          }
        }
      }else if(s.kind==='raster')drawMotion(ctx,${w},${h},s.motion,loaded[index]!,q);
      else drawEffects(ctx,${w},${h},s.sound,q);
      if(${JSON.stringify(snapshot.options.transition)}==='Dip to black'&&s.sequence?.transition!=='Dip to black'){
        const length=Math.min(.22,s.seconds/3);
        const mask=Math.max(index>0?1-q/length:0,index+1<sceneData.length?1-(s.seconds-q)/length:0,0);
        if(mask>0){ctx.fillStyle='rgba(0,0,0,'+mask+')';ctx.fillRect(0,0,${w},${h});}
      }
    }
    frame();
    window.__timelines={wanderer:gsap.timeline({paused:true}).to(clock,{
      t:${timed.duration},duration:${timed.duration},ease:'none',onUpdate:frame},0)};
  `},bundle:true,write:false,platform:'browser',format:'esm',target:'chrome120'});
  await writeFile(join(dir,'scene.js'),outputFiles[0].contents);
  let mediaMarkup='';
  for(const [i,s] of timed.timeline.entries()){
    if(s.art.video)mediaMarkup+=`<video id="video-${i}" src="${s.art.video}" class="clip picture" data-start="${sec(s.start)}" data-media-start="${sec(s.mediaStart)}" data-duration="${sec(s.seconds)}" data-track-index="1" muted playsinline></video>`;
    if(s.sequence)for(const [j,t] of s.sequence.audio.entries()){
      mediaMarkup+=`<audio class="clip" id="sq-${i}-${j}" src="${t.src}" data-start="${sec(s.start+t.start)}" data-media-start="${sec(t.offset)}" data-duration="${sec(Math.min(s.seconds-t.start,t.duration))}" data-track-index="${10+j}" data-volume="${t.gain}"></audio>`;
    }
    if(s.sound){
      const voice=s.sound.tracks.find(t=>t.slot==='voice');
      for(const t of s.sound.tracks)mediaMarkup+=nativeAudio({...t,voiceDuration:voice?.duration},s.sound.spec,s.seconds,s.start,'s'+i);
    }
  }
  await writeFile(join(dir,'index.html'),`<!doctype html><html lang="en"><head><meta charset="utf-8">
<style>body{margin:0;background:#101019}#root{position:relative;width:${w}px;height:${h}px;overflow:hidden}.picture,#preview{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}#preview{z-index:2;pointer-events:none}</style><title>Wanderer export</title></head>
<body><div id="root" data-composition-id="wanderer" data-start="0" data-duration="${sec(timed.duration)}" data-width="${w}" data-height="${h}">
${mediaMarkup}
<canvas id="preview" class="clip" data-start="0" data-duration="${sec(timed.duration)}" data-track-index="0" width="${w}" height="${h}"></canvas>
</div><script src="gsap.js"></script><script type="module" src="scene.js"></script></body></html>`);
  const destination=join(dir,'result.mp4');
  const environment={...env(),HYPERFRAMES_NO_TELEMETRY:'1',DO_NOT_TRACK:'1',
    XDG_CACHE_HOME:join(dir,'cache'),HYPERFRAMES_RENDER_LOCK_DIR:join(dirname(dir),'locks')};
  await operation(process.execPath,[cli,'lint','.'],{cwd:dir,signal,timeout:30_000,environment});
  await operation(process.execPath,[cli,'render','.','-o',destination,'--fps',String(fps),'--workers','1','--no-browser-gpu','--no-best-effort',
    '--strict','--refuse-outside-files','--no-wait','--quality',snapshot.options.quality],{cwd:dir,signal,environment,onLine:line=>{
    if(!line.startsWith('@hf-progress '))return;
    try{
      const event=JSON.parse(line.slice(13));
      if(event.code==='capture'&&Number.isSafeInteger(event.done)&&Number.isSafeInteger(event.total))
        progress('Rendering native frames',event.done,event.total);
      else if(event.code==='assemble')progress('Assembling video');
      else if(event.code==='process_audio')progress('Mixing scene audio');
    }catch{/* Ignore non-structured renderer lines. */}
  }});
  progress('Verifying the MP4');
  const output=await probe(destination,signal),track=output.streams?.find(t=>t.codec_type==='video');
  if(!track||track.width!==w||track.height!==h||track.codec_name!=='h264'||track.avg_frame_rate!==fps+'/1'||
    Number(track.nb_frames)!==timed.frames||Math.abs(Number(track.duration)-timed.duration)>.08)
    throw fail('The native output did not match the planned dimensions or timing.');
  const audio=output.streams.some(t=>t.codec_type==='audio');
  const qc=await operation(formatPath('ffmpeg','FFMPEG'),qcArgs(destination),
    {cwd:dir,signal,timeout:3*60_000,withLog:true});
  const report=qualityReport(qc.out,qc.log,{hasAudio:audio,captionCount,stagedDistinct:files.size,assetReferences:references,wallSeconds:(performance.now()-before)/1000});
  return {destination,srt:srt||null,width:w,height:h,frames:timed.frames,seconds:timed.duration,audio,quality:report};
}
