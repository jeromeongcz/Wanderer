import { build } from 'esbuild';
import { mkdtemp, cp, writeFile, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { raster } from '../../app/server/artwork/raster.mjs';
import { motionDefault } from '../../app/shared/motion.ts';

const cli=process.env.HYPERFRAMES_BIN,gsap=process.env.GSAP_FILE;
if(!cli||!gsap)throw new Error('Set HYPERFRAMES_BIN and GSAP_FILE to the installed Phase 0 binaries.');
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const output=process.argv[2]?resolve(process.argv[2]):join(root,'workspace','benchmarks','motion-editor.mp4');
await mkdir(dirname(output),{recursive:true});
const dir=await mkdtemp(join(tmpdir(),'wanderer-motion-sample-'));
const run=(args)=>new Promise((ok,fail)=>{
  const env=Object.fromEntries(Object.entries(process.env).filter(([key])=>/^(HOME|USER|PATH|TMPDIR|LANG|HYPERFRAMES_BROWSER_PATH|SystemRoot)$/.test(key)));
  const child=spawn(resolve(cli),args,{cwd:dir,stdio:'inherit',env:{...env,
    HYPERFRAMES_NO_TELEMETRY:'1',DO_NOT_TRACK:'1',XDG_CACHE_HOME:join(dir,'cache'),HYPERFRAMES_RENDER_LOCK_DIR:join(dir,'locks')}});
  child.once('error',fail);child.once('close',code=>code===0?ok():fail(Error('Native HyperFrames failed; no fallback was used.')));
});
try{
  const spec={...motionDefault,seconds:4,tracks:motionDefault.tracks.map(track=>({...track,y:.79}))};
  const art=raster({preset:'Mist on the River',seed:138,width:960,height:540});
  await writeFile(join(dir,'river.png'),art);
  await cp(resolve(gsap),join(dir,'gsap.js'));
  const {outputFiles}=await build({stdin:{resolveDir:root,loader:'ts',contents:`
    import {drawMotion} from './app/shared/draw-motion.ts';
    const c=document.querySelector('canvas')!.getContext('2d')!;
    const image=document.querySelector('img')!;
    const setup=()=>{
      const spec=${JSON.stringify(spec)};
      const art={background:image,subjects:new Map(),foreground:[]};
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
<body><div id="root" data-composition-id="motion" data-start="0" data-duration="4" data-width="1920" data-height="1080">
<canvas id="preview" class="clip" data-start="0" data-duration="4" data-track-index="0" width="1920" height="1080"></canvas>
<img src="river.png" alt="" style="display:none"></div>
<script src="gsap.js"></script><script src="scene.js"></script></body></html>`);
  await run(['lint','.']);
  await run(['render','.','-o',output,'--fps','30','--workers','1','--no-browser-gpu','--no-best-effort','--strict','--refuse-outside-files','--no-wait']);
}finally{await rm(dir,{recursive:true,force:true});}
