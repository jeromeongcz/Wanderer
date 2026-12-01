import { build } from 'esbuild';
import { mkdtemp, cp, writeFile, mkdir, rm, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { raster } from '../../app/server/artwork/raster.mjs';
import { runSpeech, synthAmbience, captionCues } from '../../app/server/audio/engine.mjs';
import { nativeAudio } from '../../app/server/audio/native-track.mjs';
import { defaultSound } from '../../app/shared/sound.ts';
import { motionDefault } from '../../app/shared/motion.ts';

const cli=process.env.HYPERFRAMES_BIN,gsap=process.env.GSAP_FILE;
if(!cli||!gsap)throw new Error('Set HYPERFRAMES_BIN and GSAP_FILE to the installed Phase 0 binaries.');
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const withSound=process.argv.includes('--effects');
const destination=process.argv.slice(2).find(x=>x!=='--effects');
const output=destination?resolve(destination):join(root,'workspace','benchmarks',withSound?'Wanderer-Forest-Voices.mp4':'motion-editor.mp4');
await mkdir(dirname(output),{recursive:true});
const dir=await mkdtemp(join(tmpdir(),'wanderer-motion-sample-'));
const run=(args)=>new Promise((ok,fail)=>{
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>/^(HOME|USER|PATH|TMPDIR|LANG|HYPERFRAMES_BROWSER_PATH|SystemRoot)$/.test(key)));
  const child=spawn(resolve(cli),args,{cwd:dir,stdio:'inherit',env:{...env,
    HYPERFRAMES_NO_TELEMETRY:'1',DO_NOT_TRACK:'1',XDG_CACHE_HOME:join(dir,'cache'),HYPERFRAMES_RENDER_LOCK_DIR:join(dir,'locks')}});
  child.once('error',fail);child.once('close',code=>code===0?ok():fail(Error('Native HyperFrames failed; no fallback was used.')));
});
try{
  const spec={...motionDefault,seconds:withSound?6:4,tracks:withSound?[]:motionDefault.tracks.map(track=>({...track,y:.79}))};
  const plate=process.env.WANDERER_ART_PLATE;
  const image=withSound&&plate?'plate.jpg':'river.png';
  if(withSound&&plate)await cp(resolve(plate),join(dir,image));
  else await writeFile(join(dir,image),raster({preset:'Mist on the River',seed:138,width:960,height:540}));
  let sound, audio='';
  if(withSound){
    const text='The forest remembers every name. Speak softly. The roots are listening.';
    const source=process.env.WANDERER_SPEECH_REUSE;
    let voice;
    if(source){
      const {seconds,phones,text:spoken}=JSON.parse(await readFile(join(source,'speech.json'),'utf8'));
      if(spoken!==text)throw new Error('Saved narration differs from the benchmark text.');
      voice={bytes:await readFile(join(source,'voice.wav')),duration:seconds,phones,captions:captionCues(text,seconds,phones),text};
    }else voice=await runSpeech(text,new AbortController().signal);
    const mix={...defaultSound,effect:'Runes',color:'#d7a9ff',speaker:true,strength:.81,voiceOffset:.55,duration:6};
    const voiceMeta={slot:'voice',duration:voice.duration,phones:voice.phones,captions:voice.captions,text:voice.text};
    sound={version:1,spec:mix,tracks:[voiceMeta]};
    await writeFile(join(dir,'voice.wav'),voice.bytes);
    await writeFile(join(dir,'bed.wav'),synthAmbience(spec.seconds));
    if(process.env.WANDERER_VOICE_FIXTURE)await writeFile(resolve(process.env.WANDERER_VOICE_FIXTURE),voice.bytes);
    audio=nativeAudio({...voiceMeta,src:'voice.wav'},mix,spec.seconds)+
      nativeAudio({slot:'bed',duration:spec.seconds,voiceDuration:voice.duration,src:'bed.wav'},mix,spec.seconds);
  }
  await cp(resolve(gsap),join(dir,'gsap.js'));
  const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:`
    import {drawMotion} from './app/shared/draw-motion.ts';
    const c=document.querySelector('canvas')!.getContext('2d')!;
    const image=document.querySelector('img')!;
    const setup=()=>{
      const spec=${JSON.stringify(spec)};
      const art={background:image,subjects:new Map(),foreground:[],sound:${JSON.stringify(sound)}};
      const clock={t:0};
      function paint(){drawMotion(c,1920,1080,spec,art,clock.t);}
      paint();
      window.__timelines={motion:gsap.timeline({paused:true})
        .to(clock,{t:spec.seconds,duration:spec.seconds,ease:'none',onUpdate:paint},0)};
    };
    if(image.complete&&image.naturalWidth)setup(); else image.addEventListener('load',setup,{once:true});
  `},bundle:true,write:false,platform:'browser',format:'iife'});
  await writeFile(join(dir,'scene.js'),outputFiles[0].contents);
  await writeFile(join(dir,'index.html'),`<!doctype html><html lang="en"><head><meta charset="utf-8">
<style>body{margin:0;background:#091821}canvas{display:block}</style><title>Wanderer motion editor</title></head>
<body><div id="root" data-composition-id="motion" data-start="0" data-duration="${spec.seconds}" data-width="1920" data-height="1080">
<canvas id="preview" class="clip" data-start="0" data-duration="${spec.seconds}" data-track-index="0" width="1920" height="1080"></canvas>
<img src="${image}" alt="" style="display:none">${audio}</div>
<script src="gsap.js"></script><script src="scene.js"></script></body></html>`);
  await run(['lint','.']);
  await run(['render','.','-o',output,'--fps','30','--workers','1','--no-browser-gpu','--no-best-effort','--strict','--refuse-outside-files','--no-wait']);
}finally{await rm(dir,{recursive:true,force:true});}
