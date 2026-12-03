import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {horrorPlan,scenarios} from './plan.mjs';
import {validatePlan,configDefault} from '../../app/server/creative/schema.mjs';
import {planAssets} from '../../app/server/sequence/assets.mjs';
import {compileShots} from '../../app/server/sequence/assemble.mjs';
import {encodePng} from '../../app/server/imagegen/matte.mjs';
import {renderNative} from '../../app/server/export/native.mjs';
const out=resolve(process.argv[2]??'/tmp/wanderer-imagegen-v2-benchmark');await mkdir(out,{recursive:true});
const config={...configDefault,duration:30,quality:'Draft',renderingStyle:'Photorealistic'};
const draft=validatePlan(horrorPlan(),config,'Folklore',true,{production:true,requireV2:true,requireSequences:true});
const before=performance.now(),plan=planAssets(draft,{quality:config.quality,config}),compileMilliseconds=performance.now()-before,frames=new Map();
for(const [i,a] of plan.assets.entries()){
 const w=256,h=448,rgba=Buffer.alloc(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const p=(y*w+x)*4;rgba[p]=25+(i*9)%200;rgba[p+1]=30+y%100;rgba[p+2]=40+x%80;rgba[p+3]=!a.alpha||x>60&&x<195&&y>35&&y<420?255:0;}
 const assetId=a.fingerprint;await writeFile(join(out,assetId),encodePng({width:w,height:h,rgba}));
 frames.set(a.fingerprint,{assetId,digest:assetId,geometry:{w,h,x:0,y:0,width:w,height:h}});
}
const shots=compileShots(draft,plan,frames,{allowAudio:true});
const report={fixture:'Mara / Lola 30-second horror',seconds:shots.reduce((n,s)=>n+s.seconds,0),imageRequirements:plan.assets.length,uses:plan.assets.reduce((n,a)=>n+a.uses.length,0),reuseRate:1-plan.assets.length/plan.assets.reduce((n,a)=>n+a.uses.length,0),compileMilliseconds,processPeakRssBytes:process.resourceUsage().maxRSS*1024,providerCalls:0,imageInferenceCalls:0,
 scenarios:scenarios.map(([id,scenario])=>({id,scenario,automated:'Fixture and deterministic compilation only',hardwareGeneration:'Not run',humanQuality:'Not reviewed'})),nativeSmoke:null};
await writeFile(join(out,'creative-plan.json'),JSON.stringify(draft,null,2));await writeFile(join(out,'asset-plan.json'),JSON.stringify(plan,null,2));
if(process.argv.includes('--render')){
 const dir=join(out,'native-'+Date.now());await mkdir(dir,{recursive:true});const shot={...shots[0],seconds:3,layers:shots[0].layers.map(l=>({...l,end:Math.min(3,l.end),frames:l.frames.map(f=>({...f,asset:{id:f.src,mime:'image/png'}}))})),audio:[],cues:[]};
 try{const rendered=await renderNative({format:'9:16',options:{resolution:'720p',fps:24,quality:'looks',captions:'off'},scenes:[{seconds:3,layers:[],asset:null,fixedLength:true,motion:{seconds:3},sound:null,sequence:shot}]},{dir,media:out,signal:new AbortController().signal,progress:(...args)=>console.log(...args)});report.nativeSmoke={status:'rendered diagnostic raster fixture',...rendered};}
 catch(e){report.nativeSmoke={status:'blocked',reason:String(e.message).slice(0,1200)};}
}
await writeFile(join(out,'result.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report,null,2));
