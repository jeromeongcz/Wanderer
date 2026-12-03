import {cp,mkdir,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {performance} from 'node:perf_hooks';
import {forestPlan} from './plan.mjs';
import {planAssets} from '../../app/server/sequence/assets.mjs';
import {assembleShots} from '../../app/server/sequence/playback.mjs';
import {validatePlan,configDefault} from '../../app/server/creative/schema.mjs';
import {operation,probe} from '../../app/server/export/native.mjs';
import {actionOccurrences} from '../../app/server/creative/actions.mjs';
import {scheduleActionOccurrence} from '../../app/shared/action-playback.ts';
import {build} from 'esbuild';

if(!process.argv[2])throw Error('Pass a new or existing scratch output directory.');
const dir=resolve(process.argv[2]), own=fileURLToPath(new URL('.',import.meta.url));
const repo=resolve(own,'../..'),stage=join(dir,'stage');
const began=performance.now();
await mkdir(stage,{recursive:true});
await operation('python',[join(own,'prepare.py'),stage],{cwd:repo});
const prepareSeconds=(performance.now()-began)/1000;
const plan=validatePlan(forestPlan({withActions:true}),{...configDefault,duration:8},'Folklore',true,{production:true,requireV2:true,requireSequences:true});
const assets=planAssets(plan,{layered:true});
const voiceOptions=[{start:0.22,limit:4.58},{start:5.12,limit:2.72}];
const clips=[],prepared={},cues=[];
for(const [index,q] of plan.scenes[0].production.shots.entries()){
  for(const s of q.sequences){
    const still={background:'distance.jpg',midground:'mid.png',foreground:'front.png'}[s.kind];
    const sprite={character:'walk',expression:'reaction',object:'lantern'}[s.kind];
    if(still)prepared[s.id]={frames:[{src:still,duration:8}]};
    if(sprite)prepared[s.id]={frames:Array.from({length:8},(_,i)=>({src:sprite+'-'+i+'.png',duration:.15}))};
    if(s.kind==='narration'){
      const {start,limit}=voiceOptions[index];
      const input='narration-'+index+'.txt',out='narration-'+index+'.wav',path=join(stage,out);
      await writeFile(join(stage,input),s.description);
      await operation('ffmpeg',['-v','error','-y','-f','lavfi','-i','flite=textfile='+input+':voice=slt','-af','highpass=f=85,volume=1.3','-ar','48000',path],{cwd:stage});
      const info=await probe(path);const length=Number(info.format.duration);
      if(length>limit)throw Error('Local narration overruns the shot: '+length);
      clips.push('<audio id="narration-'+index+'" class="clip" src="'+out+'" data-track-index="1" data-start="'+start+'" data-duration="'+length+'" data-volume="0.94"></audio>');
      cues.push({start,end:start+length,text:s.description});
    }
  }
}
const shots=assembleShots(plan,prepared,{fps:24});
const walk=plan.scenes[0].production.shots[0].sequences.find(s=>s.kind==='character');
const gait=walk?.actions?.[0];
if(gait){
  const occurrence=[...actionOccurrences(walk)].find(x=>x.actionId===gait.id&&x.type==='interval');
  const scheduled=scheduleActionOccurrence(gait,occurrence,24),layer=shots[0].layers.find(x=>x.id===walk.id);
  const art=['walk-0.png','walk-3.png','walk-4.png'];
  layer.actionSchedule={fps:24,states:scheduled.states.map(state=>({startFrame:state.startFrame,endFrame:state.endFrame,frame:{src:art[state.assetIndex]??art.at(-1),crop:{x:0,y:0,width:320,height:640,w:320,h:640},digest:'fixture-'+state.assetIndex,duration:(state.endFrame-state.startFrame)/24},anchorIndex:state.assetIndex,state:state.state})),transitions:[]};
}
await Promise.all([
  cp(join(repo,'node_modules/gsap/dist/gsap.min.js'),join(stage,'gsap.min.js')),
  cp(join(repo,'app/server/sequence/playback.mjs'),join(stage,'playback.mjs')),
  build({entryPoints:[join(repo,'app/shared/sequence-frame.ts')],bundle:true,format:'esm',platform:'browser',outfile:join(stage,'sequence-frame.mjs')}),
  cp(join(own,'paint.mjs'),join(stage,'paint.mjs'))
]);
const manifest=JSON.stringify({shots,cues}).replaceAll('<','\\u003c');
await writeFile(join(stage,'index.html'),`<!doctype html><html><head><meta charset="utf-8"><title>Forest Journey</title>
<style>body{margin:0;background:#11212a}canvas{width:1280px;height:720px;display:block}</style></head><body>
<div id="root" data-composition-id="wanderer" data-start="0" data-duration="8" data-width="1280" data-height="720">
<canvas width="1280" height="720"></canvas>${clips.join('')}</div>
<script id="manifest" type="application/json">${manifest}</script><script src="gsap.min.js"></script>
<script type="module" src="paint.mjs"></script></body></html>`);
await writeFile(join(dir,'forest-plan.json'),JSON.stringify(plan,null,2)+'\n');
await writeFile(join(dir,'asset-plan.json'),JSON.stringify(assets,null,2)+'\n');
const cli=join(repo,'node_modules/hyperframes/dist/cli.js'), dest=join(dir,'Wanderer-Forest-Journey.mp4');
const allowed=Object.fromEntries(Object.entries(process.env).filter(([key])=>/^(PATH|HOME|USER|LANG|LC_[A-Z]+|TMPDIR|TEMP|SystemRoot|DISPLAY|XDG_RUNTIME_DIR|HYPERFRAMES_(BROWSER|FFMPEG|FFPROBE)_PATH)$/.test(key)));
const environ={...allowed,HYPERFRAMES_NO_TELEMETRY:'1',DO_NOT_TRACK:'1',HYPERFRAMES_RENDER_LOCK_DIR:join(dir,'lock')};
const before=performance.now();
await operation(process.execPath,[cli,'render','.','--output',dest,'--fps','24','--workers','1','--quality','looks','--strict','--no-browser-gpu','--no-best-effort','--refuse-outside-files','--no-wait'],{cwd:stage,environment:environ,onLine:line=>console.log(line)});
const renderSeconds=(performance.now()-before)/1000;
const result=await probe(dest);
const video=result.streams.find(x=>x.codec_type==='video'),audio=result.streams.find(x=>x.codec_type==='audio');
if(!audio||video.width!==1280||video.height!==720||Number(video.nb_frames)!==192||Math.abs(Number(result.format.duration)-8)>.07)throw Error('Forest Journey output did not meet its 8-second HD audio/video contract.');
await operation('ffmpeg',['-v','error','-i',dest,'-f','null','-'],{cwd:stage});
const score={renderer:'HyperFrames 0.10.4',seconds:Number(result.format.duration),frames:192,videoCodec:video.codec_name,audioCodec:audio.codec_name,prepareSeconds,renderSeconds,
  generatedArtwork:'Prepared offline procedural raster art; live ComfyUI not run',providerRequests:0,plannedImageRequirements:assets.summary.missing,
  plannedActionStateRequirements:assets.sequences.reduce((sum,x)=>sum+x.actionRequirements.reduce((n,r)=>n+r.artworks,0),0),
  actionStateFramesComposed:shots.reduce((n,q)=>n+q.layers.reduce((m,l)=>m+(l.actionSchedule?.states.length??0),0),0),actionFrameImageInference:0,actionStateSchedule:'shared deterministic 24 fps evaluator; prepared local gait artwork reused',shotSeconds:shots.map(x=>x.seconds)};
await writeFile(join(dir,'result.json'),JSON.stringify(score,null,2)+'\n');
console.log(JSON.stringify(score));
