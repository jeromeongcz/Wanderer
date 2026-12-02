import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {crc32,deflateSync} from 'node:zlib';
import {start} from '../app/server/index.mjs';
import {configDefault} from '../app/shared/creative.ts';
import {newIdentity,newScene} from '../app/shared/creative-v2.ts';
import {draftLayer} from '../app/shared/visual-production.ts';
import {defaultTimeline,defaultClip,defaultKey,neutral,composePose,inspectAnimation,easing,transformsAt,cameraPreset,effectLookAt,animationAssetIds} from '../app/shared/animation-v2.ts';
import {defaultSound,hasMouthTiming,speechMouthAt} from '../app/shared/sound.ts';
import {runSpeech,synthAmbience} from '../app/server/audio/engine.mjs';
import {readMouthCues,phoneticTiming} from '../app/server/audio/phonetic.mjs';
import {activityFromPcm} from '../app/server/audio/activity.mjs';
import {applyLayeredWalk,walkBlocker} from '../app/shared/layered-walk.ts';
import {validateAnimationV2} from '../app/server/animation-v2.mjs';

const track=(target,end,patch)=>({id:'track-'+target,target,name:'Fixture '+target,locked:false,hidden:false,
  clips:[{...defaultClip(end),keys:[defaultKey(0),{...defaultKey(end,{...neutral,...patch}),easing:'Linear'}]}]});
test('deterministic layer, camera and per-subject fade; invalid easing/overlap cannot persist',()=>{
  const a=draftLayer('A','One','Character'),b=draftLayer('B','Two','Object');
  a.id='one';a.depth=-1;b.id='two';b.depth=1;
  const art={layers:[a,b]},doc={...defaultTimeline(4),tracks:[track('one',4,{x:.3}),track('two',4,{y:-.25,rotation:60}),track('camera',4,{x:.1})]};
  const checked=validateAnimationV2(doc,4,art),at=composePose(art,checked,2);
  assert.equal(easing('Ease In',.5),.25);
  assert.ok(Math.abs(at.layers[0].x-.675)<1e-7);
  assert.equal(at.layers[1].rotation,30);
  assert.equal(at.layers[1].y,.375);
  assert.ok(inspectAnimation(art,checked).every(x=>x.position>0));
  const fade={...doc.tracks[0].clips[0],intro:'Fade',entrance:1};
  assert.equal(transformsAt(fade,0).opacity,0);
  assert.equal(transformsAt(fade,1).opacity,1);
  const wrong=structuredClone(doc);wrong.tracks[0].clips[0].keys[1].easing='ease-in-out';
  assert.throws(()=>validateAnimationV2(wrong,4,art),/easing/);
  wrong.tracks[0].clips[0].keys[1].easing='Linear';
  wrong.tracks[0].clips.push({...defaultClip(4),start:1});
  assert.throws(()=>validateAnimationV2(wrong,4,art),/overlapping clips/);
});
test('pose images swap without moving the target and layered attachments inherit the rig pivot',()=>{
  const parent={...draftLayer('body','Body','Character'),id:'body',x:.5,y:.5,identityId:'person'};
  const child={...draftLayer('arm','Arm','Character'),id:'arm',x:.7,y:.5,identityId:'person'};
  const variant={...draftLayer('arm-wave','Prepared wave','Character'),id:'wave',visible:false,x:.1,identityId:'person'};
  const prop={...draftLayer('lantern','Lantern','Object'),id:'lantern',x:.8,y:.5};
  const unneeded={...variant,id:'unused',assetId:'offline-original'};
  const art={layers:[parent,child,variant,prop,unneeded]};
  const doc={...defaultTimeline(4),tracks:[track('body',4,{rotation:180,x:.2})],character:{
    attachments:[{child:'arm',parent:'body'},{child:'lantern',parent:'arm'}],
    poses:[{target:'arm',cues:[{time:2,source:'wave'},{time:3,source:'arm'}]}]}};
  const validated=validateAnimationV2(doc,4,art);
  assert.deepEqual(animationAssetIds(art,validated),['body','arm','arm-wave','lantern']);
  const [b,a,v,p]=composePose(art,validated,2,2).layers;
  assert.ok(Math.abs(b.x-.6)<1e-7);
  assert.ok(Math.abs(a.x-.6)<1e-7);
  assert.ok(Math.abs(a.y-.9)<1e-7);
  assert.ok(Math.abs(p.y-1.1)<1e-7);
  assert.equal(a.rotation,90);
  assert.equal(a.assetId,'arm-wave');
  assert.equal(v.visible,false);
  assert.equal(composePose(art,validated,3).layers[1].assetId,'arm');
  const cyclic=structuredClone(doc);cyclic.character.attachments.push({child:'body',parent:'arm'});
  assert.throws(()=>validateAnimationV2(cyclic,4,art),/cyclic/);
  const duplicate=structuredClone(doc);duplicate.character.poses[0].cues[1].time=2;
  assert.throws(()=>validateAnimationV2(duplicate,4,art),/unique pose cue/);
  assert.throws(()=>validateAnimationV2(doc,4,{layers:[parent,child,{...variant,visible:true},prop]}),/hidden layer/);
  assert.throws(()=>validateAnimationV2(doc,4,{layers:[parent,child,{...variant,identityId:'other'},prop]}),/same kind and identity/);
});
test('prepared mouth sprites follow local phonemes at the scene time and offset',()=>{
  const layer=(id,visible)=>({...draftLayer(id,id,'Character'),id,visible,identityId:'face'});
  const art={layers:[layer('closed',true),layer('open',false),layer('round',false)]};
  const doc=validateAnimationV2({...defaultTimeline(1),character:{attachments:[],poses:[],lipSync:{target:'closed',open:'open',round:'round'}}},1,art);
  const sound={spec:{...defaultSound,voiceOffset:.5},tracks:[{slot:'voice',phones:[[0,.18,'pau'],[.18,.36,'aa'],[.36,.54,'oo'],[.54,.72,'uw']]}]};
  assert.equal(composePose(art,doc,0,1,undefined,{sound,time:.56}).layers[0].assetId,'closed');
  assert.equal(composePose(art,doc,0,1,undefined,{sound,time:.77}).layers[0].assetId,'open');
  assert.equal(composePose(art,doc,0,1,undefined,{sound,time:1.13}).layers[0].assetId,'round');
  assert.throws(()=>validateAnimationV2(doc,1,{layers:art.layers.map(l=>l.id==='open'?{...l,visible:true}:l)}),/hidden mouth image/);
});

test('mouth sprites follow only the selected generated speaker and trimmed source time',()=>{
  const layer=(id,visible)=>({...draftLayer(id,id,'Character'),id,visible});
  const art={layers:[layer('closed',true),layer('open',false)]};
  const doc={...defaultTimeline(4),character:{attachments:[],poses:[],lipSync:{target:'closed',open:'open',speaker:'Guide'}}};
  const clip={id:'clip',asset_id:'guide',speaker:'Guide',caption:'Up.',start:1,sourceIn:.2,sourceOut:.6,gain:1};
  const sound={spec:defaultSound,tracks:[],dialogue:[clip,{...clip,speaker:'Traveler',start:2}],
    dialoguePhonemes:{guide:[[0,.23,'pau'],[.23,.45,'aa'],[.45,.65,'pau']]}};
  const frame=time=>composePose(art,doc,time,1,undefined,{sound,time}).layers[0].assetId;
  assert.equal(frame(1.13),'open');
  assert.equal(frame(.8),'closed');
  assert.equal(frame(2.13),'closed','another speaker must not trigger this mouth');
});
test('recording volume uses trimmed source time, keeps pauses closed and never invents rounded phonemes',()=>{
  const samples=Buffer.alloc(320*2*8);
  for(let i=320*2;i<320*4;i++)samples.writeInt16LE(i%2?4800:-4800,i*2);
  const activity=activityFromPcm(samples);
  assert.equal(activity,'c0');
  assert.equal(activityFromPcm(Buffer.alloc(320*8)),'0');
  const clip={asset_id:'voice',speaker:'Guide',start:1,sourceIn:.04,sourceOut:.24,gain:1};
  const sound={spec:defaultSound,tracks:[],dialogue:[clip,{...clip,speaker:'Guest',start:2}],dialogueActivity:{voice:activity}};
  assert.ok(hasMouthTiming(sound,'Guide'));
  assert.deepEqual(speechMouthAt(sound,1.01,'Guide'),{open:0,width:1});
  assert.deepEqual(speechMouthAt(sound,1.06,'Guide'),{open:.65,width:1});
  assert.deepEqual(speechMouthAt(sound,1.15,'Guide'),{open:0,width:1});
  assert.deepEqual(speechMouthAt(sound,2.06,'Guide'),{open:0,width:1});
  assert.equal(speechMouthAt({...sound,dialogue:[{...clip,gain:0}]},1.06,'Guide').open,0);
  assert.equal(speechMouthAt({...sound,dialoguePhonemes:{voice:[[.08,.16,'uw']]}},1.06,'Guide').width,.61);
});
test('validated phonetic mouth cues take precedence over volume and keep closures at the source time',async()=>{
  const fixtures={mouthCues:[{start:0,end:.2,value:'A'},{start:.2,end:.4,value:'D'},{start:.45,end:.64,value:'F'}]};
  const cues=readMouthCues(fixtures,.64);
  assert.throws(()=>readMouthCues({mouthCues:[{start:0,end:.2,value:'Z'}]},1),/invalid mouth timing/);
  assert.throws(()=>readMouthCues({mouthCues:[...fixtures.mouthCues,{start:.6,end:.7,value:'X'}]},1),/invalid mouth timing/);
  assert.throws(()=>readMouthCues(fixtures,.15),/invalid mouth timing/);
  await assert.rejects(phoneticTiming('unused','audio/wav',121,AbortSignal.timeout(1000)),/120 seconds/);
  const speaker='Guide',asset_id='voice',sound={spec:defaultSound,tracks:[],dialogueMouthCues:{voice:cues},dialogueActivity:{voice:'ffff'},
    dialogue:[{asset_id,speaker,start:1,sourceIn:.1,sourceOut:.64,gain:1}]};
  assert.ok(hasMouthTiming(sound,speaker));
  assert.equal(speechMouthAt(sound,1.02,speaker).open,0);
  assert.equal(speechMouthAt(sound,1.17,speaker).open,.8);
  assert.equal(speechMouthAt(sound,1.33,speaker).open,0);
  assert.equal(speechMouthAt(sound,1.43,speaker).width,.65);
  assert.equal(speechMouthAt(sound,1.55,speaker).open,0);
});
test('one shot evaluates two independent mouth bindings and stages both hidden forms',()=>{
  const layer=(id,visible)=>({...draftLayer(id,id,'Character'),id,visible});
  const art={layers:[layer('guide',true),layer('traveler',true),layer('guide-open',false),layer('traveler-open',false),layer('unused',false)]};
  const mouths=[{target:'guide',open:'guide-open',speaker:'Guide'},{target:'traveler',open:'traveler-open',speaker:'Traveler'}];
  const doc=validateAnimationV2({...defaultTimeline(4),character:{attachments:[],poses:[],mouths}},4,art);
  const clip={id:'clip',asset_id:'voice',speaker:'Guide',caption:'Up.',start:1,sourceIn:.2,sourceOut:.6,gain:1};
  const sound={spec:defaultSound,tracks:[],dialogue:[clip,{...clip,speaker:'Traveler',start:2}],
    dialoguePhonemes:{voice:[[0,.23,'pau'],[.23,.45,'aa'],[.45,.65,'pau']]}};
  const frame=time=>composePose(art,doc,time,1,undefined,{sound,time}).layers.slice(0,2).map(x=>x.assetId);
  assert.deepEqual(frame(1.13),['guide-open','traveler']);
  assert.deepEqual(frame(2.13),['guide','traveler-open']);
  assert.deepEqual(frame(3),['guide','traveler']);
  assert.deepEqual(animationAssetIds(art,doc),['guide','traveler','guide-open','traveler-open']);
  assert.throws(()=>validateAnimationV2({...doc,character:{...doc.character,mouths:[mouths[0],mouths[0]]}},4,art),/duplicate mouth target/);
  assert.throws(()=>validateAnimationV2({...doc,character:{...doc.character,lipSync:mouths[0]}},4,art),/conflicting lip-sync formats/);
  const legacy=validateAnimationV2({...doc,character:{attachments:[],poses:[],lipSync:mouths[0]}},4,art);
  assert.deepEqual(legacy.character.lipSync,mouths[0]);
});
test('two-joint rig follows interpolated targets with fixed bone lengths and clamps unreachable goals',()=>{
  const layer=(id,x,y)=>({...draftLayer(id,id,'Character'),id,x,y});
  const art={layers:[layer('upper',.35,.4),layer('lower',.45,.4),layer('tip',.55,.4)]};
  const limb={upper:'upper',lower:'lower',tip:'tip',bend:1,keys:[{time:0,x:.49,y:.53},{time:1,x:.49,y:.27},{time:2,x:.95,y:.4}]};
  const raw={...defaultTimeline(2),character:{poses:[],attachments:[{child:'lower',parent:'upper'},{child:'tip',parent:'lower'}],limbs:[limb]}};
  const doc=validateAnimationV2(raw,2,art),aspect=16/9;
  const length=(a,b)=>Math.hypot((a.x-b.x)*aspect,a.y-b.y);
  const [a,b,c]=composePose(art,doc,.25,aspect).layers;
  assert.ok(Math.abs(c.x-.49)<1e-8&&Math.abs(c.y-.465)<1e-8);
  assert.ok(Math.abs(length(a,b)-.1*aspect)<1e-8&&Math.abs(length(b,c)-.1*aspect)<1e-8);
  const [u,,t]=composePose(art,doc,2,aspect).layers;
  assert.ok(length(u,t)<.2*aspect&&length(u,t)>.2*aspect-1e-5);
  assert.throws(()=>validateAnimationV2({...raw,tracks:[track('lower',2,{x:.1})]},2,art),/keyframed joint/);
  assert.throws(()=>validateAnimationV2({...raw,character:{...raw.character,limbs:[limb,limb]}},2,art),/joint overlap/);
  const left=composePose(art,{...doc,character:{...doc.character,limbs:[{...limb,bend:-1}]}},.25,aspect).layers[1];
  assert.ok(length(b,left)>.05);
});
test('layered walk adds an opposite-phase gait without touching existing animation',()=>{
  const layer=(id,kind='Character')=>({...draftLayer(id,id,kind),id});
  const art={layers:['body','left','right','arm','other'].map(id=>layer(id))};
  const rig={body:'body',leftLeg:'left',rightLeg:'right',rightArm:'arm'};
  const doc={...defaultTimeline(3.3),tracks:[track('other',3.3,{x:.02})],character:{attachments:[],poses:[]}};
  const raw=applyLayeredWalk(doc,art,rig,1,1);
  const saved=validateAnimationV2(raw,3.3,art,doc);
  assert.equal(raw.tracks[0],doc.tracks[0]);
  assert.deepEqual(saved.character.attachments,[{child:'left',parent:'body'},{child:'right',parent:'body'},{child:'arm',parent:'body'}]);
  const [,left,right]=composePose(art,saved,0).layers;
  assert.equal(left.rotation,-24);assert.equal(right.rotation,24);
  const [,swappedLeft,swappedRight]=composePose(art,saved,.55).layers;
  assert.ok(swappedLeft.rotation>20&&swappedRight.rotation<-20);
  const points=t=>composePose(art,saved,t).layers.slice(0,4).map(l=>[l.x,l.y,l.rotation].map(n=>Math.abs(n)<1e-8?0:n));
  assert.deepEqual(points(0),points(1.1),'the next cycle starts at the same pose');
  assert.match(walkBlocker(saved,art,rig),/already has motion/);
  assert.match(walkBlocker(doc,art,{...rig,rightLeg:'left'}),/different layer/);
  assert.throws(()=>applyLayeredWalk(doc,art,rig,0,1),/pace/);
  assert.match(walkBlocker({...doc,character:{attachments:[{child:'left',parent:'other'}],poses:[]}},art,rig),/different parent/);
});
test('camera presets produce keyframes; seeded effect look uses validated local time and easing',()=>{
  const art={layers:[draftLayer('bg','Moonlit ridge','Background')]};
  const fx={id:'f',effect:'Fog',start:1,end:4,seed:11,intensity:0,speed:1,angle:0,opacity:0,color:'#ddddff',plane:'front',
    keys:[{time:2,intensity:1,opacity:.6,easing:'Linear'}]};
  const camera=track('camera',4,{});
  camera.clips[0].keys=cameraPreset('Push in',4);
  const raw={...defaultTimeline(4),tracks:[camera],effects:[fx]};
  const doc=validateAnimationV2(raw,4,art);
  assert.equal(doc.tracks[0].clips[0].keys[1].transform.scale,1.28);
  assert.deepEqual(effectLookAt(doc.effects[0],2),{intensity:.5,opacity:.3});
  assert.deepEqual(effectLookAt(doc.effects[0],3.5),{intensity:1,opacity:.6});
  const invalid=structuredClone(raw);invalid.effects[0].keys.push({...fx.keys[0]});
  assert.throws(()=>validateAnimationV2(invalid,4,art),/unique effect keyframe/);
});
function sprite(paint){
  const size=128,stride=size*4+1,raw=Buffer.alloc(size*stride);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++)raw.set(paint(x,y),y*stride+x*4+1);
  const head=Buffer.alloc(13);head.writeUInt32BE(size);head.writeUInt32BE(size,4);head[8]=8;head[9]=6;
  const chunk=(name,data)=>{
    const n=Buffer.alloc(4),c=Buffer.alloc(4),payload=Buffer.concat([Buffer.from(name),data]);
    n.writeUInt32BE(data.length);c.writeUInt32BE(crc32(payload));return Buffer.concat([n,payload,c]);
  };
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
}
const ellipse=(x,y,cx,cy,rx,ry)=>((x-cx)/rx)**2+((y-cy)/ry)**2<1;
test('layered shot reapproval and actual export queue manifest',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wanderer-av2-test-'));
  const output=process.env.WANDERER_AV2_SAMPLE;
  let manifest;
  const server=await start({dir,port:0,...(output?{}:{renderer:async(s)=>{manifest=s;throw Error('test capture');}})});
  t.after(async()=>{await server.close();await rm(dir,{force:true,recursive:true});});
  const root=`http://127.0.0.1:${server.port}/api`;
  async function req(path,body){
    const res=await fetch(root+path,body===undefined?{}:{method:'POST',headers:{'x-wanderer':'1','content-type':'application/json'},body:JSON.stringify(body)});
    const data=await res.json();return {status:res.status,data};
  }
  const state=async()=> (await req('/state')).data;
  const until=async(fn,max=6000)=>{
    const end=Date.now()+max;
    while(Date.now()<end){const v=await fn();if(v)return v;await new Promise(r=>setTimeout(r,100));}
    assert.fail('Timed out waiting for local job.');
  };
  const id=(await req('/projects',{title:'Moonlit ridge · layer motion',kind:'Folklore',format:'16:9'})).data.id;
  const base='/projects/'+id;
  const seconds=5;
  const config=(await req(base+'/creative/config',{version:0,config:{...configDefault,duration:seconds}})).data;
  const production=newScene(seconds),shot=production.shots[0].id;
  const data={schemaVersion:2,title:'Moonlit ridge',logline:'Mist and foliage at dusk.',storyArc:'Night settles over the ridge.',characters:[],
    environments:[{name:'Ridge',description:'A moonlit alpine valley',identity:newIdentity()}],scenes:[{
      title:'Moonlit ridge',seconds,beat:'Night settles',narration:'The valley is still.',characters:[],dialogue:[],environment:'Ridge',
      shot:'Wide',art:'Cinematic blue valley',motion:'Slow parallax',transition:'Cut',audio:'Wind',sourceIds:[],production}]};
  const saved=await req(base+'/creative/draft',{version:config.version,draft:data});assert.equal(saved.status,200,JSON.stringify(saved.data));
  assert.equal((await req(base+'/creative/approve',{version:saved.data.version,continue:true})).status,200);
  const s=(await state()).scenes.find(x=>x.project_id===id),path='/scenes/'+s.id;
  const pixels=async(preset,seed)=>{
    const j=await req(path+'/artwork/generate',{preset,seed});
    assert.equal(j.status,202);
    if(j.data.id)await until(async()=>{const row=(await state()).jobs.find(x=>x.id===j.data.id);if(row?.state==='failed')assert.fail(row.detail);return row?.state==='completed';});
    return (await state()).scenes.find(x=>x.id===s.id).asset_id;
  };
  const background=await pixels('Moonlit Ridge',158),field=await pixels('Foreground Foliage',671);
  const variation=await pixels('Foreground Foliage',991);
  await pixels('Moonlit Ridge',158);
  const layers=[{...draftLayer(background,'Moonlit valley','Background'),scale:1.09,depth:-.6},
    {...draftLayer(field,'Left foreground','Foreground'),width:.56,height:1.08,x:.21,y:.65,scale:1.35,depth:.45},
    {...draftLayer(field,'Right foreground','Foreground'),width:.48,height:1,x:.85,y:.57,scale:1.42,depth:.8},
    {...draftLayer(variation,'Alternate foliage pose','Foreground'),visible:false}];
  if(output){
    const upload=async(name,png)=>{
      const response=await fetch(root+path+'/import',{method:'POST',headers:{'x-wanderer':'1','content-type':'image/png','x-file-name':name},body:png});
      assert.equal(response.status,201);return (await response.json()).id;
    };
    const headArt=await upload('moon-spirit.png',sprite((x,y)=>{
      if(!ellipse(x,y,64,65,59,59))return [0,0,0,0];
      if(ellipse(x,y,48,51,5,8)||ellipse(x,y,80,51,5,8))return [25,49,90,255];
      const v=Math.max(0,1-Math.hypot((x-47)/100,(y-38)/100));
      return [112+v*101,148+v*88,201+v*49,255];
    }));
    const mouthArt=async (name,rx,ry)=>upload(name+'.png',sprite((x,y)=>{
      if(!ellipse(x,y,64,64,rx,ry))return [0,0,0,0];
      return y<64&&ry>6&&ellipse(x,y,64,62,rx*.78,ry*.45)?[232,223,217,255]:[45,25,65,255];
    }));
    const front=[headArt,await mouthArt('closed',40,5),await mouthArt('open',37,24),await mouthArt('rounded',22,28)];
    for(const [i,asset] of front.entries()){
      const base=draftLayer(asset,['Moon spirit','Closed mouth','Open mouth','Rounded mouth'][i],'Character');
      layers.push({...base,x:.34,y:i===0?.51:.556,width:i===0?.23:.092,height:i===0?.40:.14,visible:i<2,depth:.38});
    }
    const other=await upload('sun-spirit.png',sprite((x,y)=>{
      if(!ellipse(x,y,64,65,59,59))return [0,0,0,0];
      if(ellipse(x,y,48,51,5,8)||ellipse(x,y,80,51,5,8))return [85,39,13,255];
      const v=Math.max(0,1-Math.hypot((x-47)/100,(y-38)/100));
      return [180+v*54,105+v*105,51+v*89,255];
    }));
    layers.push({...layers[4],id:crypto.randomUUID(),assetId:other,title:'Sun spirit',x:.66},
      {...layers[5],id:crypto.randomUUID(),title:'Sun closed mouth',x:.66});
    for(const [index,title] of ['Walker far leg','Walker near leg'].entries()){
      const asset=await upload(title+'.png',sprite((x,y)=>{
        const shading=index===0?.74:1;
        if(ellipse(x,y,76,105,39,17))return [151*shading,97*shading,55*shading,255];
        if(y>=7&&y<104&&Math.abs(x-(57+(y-7)/21))<20-(y-7)/20)
          return [229*shading,146*shading,69*shading,255];
        return [0,0,0,0];
      }));
      layers.push({...draftLayer(asset,title,'Character'),x:index===0?.625:.69,y:.635,width:.095,height:.31,anchorX:.45,anchorY:.07,depth:.37});
    }
    // Legs render behind the overlapping lower body, not on top of the face.
    const legs=layers.splice(10,2);
    layers.splice(8,0,...legs);
    for(const [i,title] of ['Guide upper arm','Guide forearm','Guide hand'].entries()){
      const limb=await upload(title+'.png',sprite((x,y)=>{
        const inside=i===2?ellipse(x,y,55,64,32,28):x>=10&&x<=124&&Math.abs(y-64)<29-(x-10)/12;
        return inside?[123+i*28,176+i*15,231+i*8,255]:[0,0,0,0];
      }));
      layers.push({...draftLayer(limb,title,'Character'),x:.405+i*.062,y:.545,width:i===2?.043:.075,height:i===2?.076:.133,anchorX:i===2?.43:.08,anchorY:.5,depth:.38});
    }
  }
  const a=await req(path+'/visual-composition',{op:'save',version:0,shot,doc:{layers}});
  assert.equal(a.status,200,JSON.stringify(a.data));
  const animation=path+'/animation-v2';
  const doc={...defaultTimeline(seconds),tracks:[track(layers[1].id,seconds,{x:.14,rotation:7}),track(layers[2].id,seconds,{x:-.12,y:.11,rotation:-5}),track('camera',seconds,{scale:1.12})],
    character:{attachments:[{child:layers[2].id,parent:layers[1].id}],poses:[{target:layers[2].id,cues:[{time:1.5,source:layers[3].id}]}]},
    effects:[{id:'warm-dust',effect:'Embers',start:0,end:3,seed:31,intensity:.57,speed:.7,angle:36,opacity:.65,color:'#efbb76',plane:'front',keys:[{time:0,intensity:.35,opacity:.33,easing:'Linear'},{time:2,intensity:.65,opacity:.72,easing:'Ease In Out'}]}]};
  const m=await req(animation,{op:'save',shot,version:0,visualVersion:a.data.version,doc});
  assert.equal(m.status,200,JSON.stringify(m.data));
  let version=1;
  const approve=()=>req(animation,{op:'approve',shot,version,visualVersion:a.data.version,confirm:true});
  assert.equal((await approve()).status,409);
  const yes=await req(path+'/visual-composition',{op:'approve',shot,version:a.data.version,confirm:true});assert.equal(yes.status,200,JSON.stringify(yes.data));
  assert.equal((await approve()).status,200);
  assert.equal((await state()).gates[id].visuals,true);
  if(output){
    const speech=await req(path+'/sound/synthesize',{slot:'voice',text:'The valley is still.'});
    assert.equal(speech.status,202,JSON.stringify(speech.data));
    await until(async()=>{const j=(await state()).jobs.find(x=>x.id===speech.data.id);if(j?.state==='failed')assert.fail(j.detail);return j?.state==='completed';});
    assert.equal((await req(animation+'?shot='+shot)).data.stale,true);
    doc.character.attachments.push({child:layers[5].id,parent:layers[4].id});
    doc.character.lipSync={target:layers[5].id,open:layers[6].id,round:layers[7].id};
    doc.tracks.push(track(layers[4].id,seconds,{rotation:9,x:.045}));
    const talking=await req(animation,{op:'save',shot,version,visualVersion:a.data.version,doc});
    assert.equal(talking.status,200,JSON.stringify(talking.data));version=talking.data.version;
    assert.equal(talking.data.doc.character.lipSync.target,layers[5].id);
  }else{
    const uploaded=await fetch(root+path+'/sound/import/voice',{method:'POST',headers:{'x-wanderer':'1','content-type':'audio/wav','x-file-name':'fixture.wav'},body:synthAmbience(2)});
    assert.equal(uploaded.status,201);
  }
  assert.equal((await req(animation+'?shot='+shot)).data.stale,true);
  assert.equal((await approve()).status,200);
  const sound=(await state()).sound[s.id],voice=sound.tracks.find(t=>t.slot==='voice');
  const cues=[{start:.1,end:Math.min(voice.duration??1.2,1.2),text:'The valley is still.'}];
  const changed=await req(path+'/sound/captions',{version:sound.version,track:voice.id,cues});
  assert.equal(changed.status,200,JSON.stringify(changed.data));
  assert.equal((await req(animation+'?shot='+shot)).data.stale,true);
  assert.equal((await approve()).status,200);
  assert.equal((await state()).gates[id].visuals,true);
  const timing=await req(path+'/sound/save',{version:changed.data.version,spec:{...changed.data.spec,voiceOffset:.5,
    timing:{voice:{at:0,in:.25,out:Math.min(voice.duration??1.1,1.1),muted:false}}}});
  assert.equal(timing.status,200,JSON.stringify(timing.data));
  assert.equal((await req(animation+'?shot='+shot)).data.stale,true);
  assert.equal((await approve()).status,200);
  const dialogue=[];
  let i=0;
  for(const speaker of ['Guide','Traveler']){
    const caption=i?'I see it.':output?'Ooh, blue moon.':'Look up.';
    let row;
    if(output&&i){
      const choice='rms';
      const voices=(await req('/sound/voices')).data.voices;
      assert.ok(voices.some(v=>v.id===choice),'Real sample needs '+choice);
      const setup={slot:'dialogue',voice:choice,text:caption};
      const task=await req(path+'/sound/synthesize',setup);
      assert.equal(task.status,202,JSON.stringify(task.data));
      await until(async()=>{const j=(await state()).jobs.find(x=>x.id===task.data.id);if(j?.state==='failed')assert.fail(j.detail);return j?.state==='completed';});
      row=(await state()).sound[s.id].dialogueSources.find(x=>x.voice===choice);
      assert.equal(row.line,caption);
      assert.deepEqual((await req(path+'/sound/synthesize',setup)).data,{reused:true,asset_id:row.asset_id});
    }else{
      const body=output?execFileSync(process.env.HYPERFRAMES_FFMPEG_PATH||'ffmpeg',
        ['-v','error','-f','wav','-i','pipe:0','-c:a','libmp3lame','-f','mp3','pipe:1'],
        {input:(await runSpeech(caption,AbortSignal.timeout(5000),'slt')).bytes,timeout:5000}):synthAmbience(1);
      const response=await fetch(root+path+'/sound/import/dialogue',{method:'POST',
        headers:{'x-wanderer':'1','content-type':output?'audio/mpeg':'audio/wav','x-file-name':speaker+(output?'.mp3':'.wav')},body});
      assert.equal(response.status,201,await response.clone().text());
      const {id}=await response.json();
      row=(await state()).sound[s.id].dialogueSources.find(x=>x.asset_id===id);
      assert.equal(row.activityReady,false);
    }
    const {asset_id}=row;
    dialogue.push({id:crypto.randomUUID(),speaker,asset_id,caption,start:i?3:1.5,sourceIn:output&&!i ? .04 : 0,sourceOut:Math.min(1.45,row.duration),gain:.8});
    i++;
  }
  assert.equal((await req(path+'/sound/synthesize',{slot:'dialogue',voice:'invalid',text:'Unused'})).status,400);
  if(output){
    const phrase='The valley is still.';
    const slt=await runSpeech(phrase,AbortSignal.timeout(5000),'slt'),rms=await runSpeech(phrase,AbortSignal.timeout(5000),'rms');
    assert.notDeepEqual(slt.bytes,rms.bytes);
    assert.ok(slt.phones.length&&rms.phones.length);
  }
  assert.equal((await req(animation+'?shot='+shot)).data.stale,false,'an unused recording is not a timeline edit');
  const analyze=path+'/sound/analyze-dialogue',imported=dialogue[0].asset_id;
  const phonetic={asset_id:imported,mode:'phonetic'};
  assert.equal((await req(analyze,{...phonetic,mode:'unknown'})).status,400);
  assert.equal((await req(analyze,{asset_id:crypto.randomUUID()})).status,404);
  const runAnalysis=await req(analyze,{asset_id:imported});
  assert.equal(runAnalysis.status,202,JSON.stringify(runAnalysis.data));
  await until(async()=>{const j=(await state()).jobs.find(x=>x.id===runAnalysis.data.id);if(j?.state==='failed')assert.fail(j.detail);return j?.state==='completed';});
  assert.deepEqual((await req(analyze,{asset_id:imported})).data,{reused:true,asset_id:imported});
  assert.equal((await state()).sound[s.id].dialogueSources.find(r=>r.asset_id===imported).activityReady,true);
  assert.equal((await req(animation+'?shot='+shot)).data.stale,false,'analysis of an unused recording does not change approval');
  const setting={version:timing.data.version,clips:dialogue};
  const overlap=await req(path+'/sound/dialogue',{...setting,clips:dialogue.map(c=>({...c,start:1.5}))});
  assert.equal(overlap.status,400);assert.match(overlap.data.error,/without overlap/);
  assert.equal((await req(path+'/sound/dialogue',{...setting,clips:[{...dialogue[0],asset_id:voice.asset_id}]})).status,400);
  const out=await req(path+'/sound/dialogue',{...setting,clips:dialogue.map(c=>({...c,start:c.start+3}))});
  assert.equal(out.status,200);assert.match((await approve()).data.error,/past the end/);
  const edited=await req(path+'/sound/dialogue',{...setting,version:out.data.version});
  assert.equal(edited.status,200,JSON.stringify(edited.data));assert.equal(edited.data.tracks[0].asset_id,voice.asset_id);
  assert.deepEqual((await state()).sound[s.id].dialogue,dialogue);
  if(output){
    const prev=await req(animation+'?shot='+shot);
    doc.character.lipSync.speaker='Unassigned';
    const unmatched=await req(animation,{op:'save',shot,version,visualVersion:a.data.version,doc});
    assert.equal(unmatched.status,200,JSON.stringify(unmatched.data));version=unmatched.data.version;
    assert.match((await approve()).data.error,/needs speech timing/);
    doc.character.mouths=[{...doc.character.lipSync,speaker:'Guide'},{target:layers[11].id,open:layers[6].id,round:layers[7].id,speaker:'Traveler'}];
    delete doc.character.lipSync;
    doc.character.attachments.push({child:layers[11].id,parent:layers[10].id});
    const [upper,lower,tip]=layers.slice(12,15).map(l=>l.id);
    doc.character.attachments.push({child:upper,parent:layers[4].id},{child:lower,parent:upper},{child:tip,parent:lower});
    doc.character.limbs=[{upper,lower,tip,bend:-1,keys:[{time:0,x:.522,y:.55},{time:1,x:.465,y:.447},
      {time:1.5,x:.49,y:.43},{time:2.25,x:.465,y:.5},{time:3,x:.475,y:.52},{time:5,x:.522,y:.55}]}];
    const walking=applyLayeredWalk(doc,{layers},{body:layers[10].id,leftLeg:layers[8].id,rightLeg:layers[9].id},1,1);
    const linked=await req(animation,{op:'save',shot,version,visualVersion:a.data.version,doc:walking});
    assert.equal(linked.status,200,JSON.stringify(linked.data));version=linked.data.version;
    assert.deepEqual(linked.data.doc.character.mouths.map(m=>m.speaker),['Guide','Traveler']);
    assert.equal(linked.data.doc.tracks.filter(t=>t.name.startsWith('Walk')).length,3);
    const legRange=inspectAnimation({layers},linked.data.doc).find(l=>l.id===layers[8].id);
    assert.ok(legRange.rotation>40);
    const tipAt=composePose({layers},linked.data.doc,1.5,16/9).layers.find(l=>l.id===tip);
    assert.ok(Math.abs(tipAt.y-.43*1.036+.018)<.04,'reaches the hand cue after camera adjustment');
    assert.ok(linked.data.sound.dialoguePhonemes[dialogue[1].asset_id].length);
    assert.equal(linked.data.sound.dialoguePhonemes[imported],undefined);
    assert.match(linked.data.sound.dialogueActivity[imported],/[1-9a-f]/);
    assert.equal((await req(analyze,{asset_id:dialogue[1].asset_id})).status,409);
    assert.equal(prev.data.doc.character.lipSync.speaker,undefined);
  }
  assert.equal((await req(path+'/sound/dialogue',setting)).status,409);
  assert.equal((await req(animation+'?shot='+shot)).data.stale,true);
  assert.equal((await approve()).status,200);
  if(output&&process.env.WANDERER_RHUBARB_PATH){
    const job=await req(analyze,phonetic);
    assert.equal(job.status,202,JSON.stringify(job.data));
    await until(async()=>{const j=(await state()).jobs.find(x=>x.id===job.data.id);if(j?.state==='failed')assert.fail(j.detail);return j?.state==='completed';},15000);
    const ready=(await req(animation+'?shot='+shot)).data;
    const cues=ready.sound.dialogueMouthCues[imported];
    assert.ok(new Set(cues.map(c=>c[2])).size>=3&&cues.some(c=>['E','F'].includes(c[2])),JSON.stringify(cues));
    assert.equal(ready.stale,true,'an already bound mouth must be reapproved after phonetic analysis');
    assert.deepEqual((await req(analyze,phonetic)).data,{reused:true,asset_id:imported});
    assert.equal((await approve()).status,200);
    console.log('Imported MP3 cues',JSON.stringify(cues));
  }
  const options={resolution:'720p',fps:24,quality:'draft',captions:'srt',transition:'Cut',sceneId:s.id};
  const run=await req(base+'/export',options);assert.equal(run.status,202,JSON.stringify(run.data));
  if(output){
    const result=await until(async()=>{const e=(await state()).exports.find(x=>x.id===run.data.id);if(['failed','cancelled','interrupted'].includes(e?.state))assert.fail(e.detail);return e?.state==='completed'&&e;},130_000);
    assert.equal(result.result.frames,120);
    assert.equal(result.result.seconds,5);
    assert.equal(result.result.audio,true);
    const subtitles=await fetch(root+'/exports/'+result.id+'/srt');assert.equal(subtitles.status,200);
    const srt=await subtitles.text();assert.match(srt,/00:00:00,500 --> 00:00:01,350/);assert.match(srt,/The valley is still/);
    assert.match(srt,/Guide: Ooh, blue moon\./);assert.match(srt,/Traveler: I see it\./);
    await writeFile(output+'.srt',srt);
    const mp4=await fetch(root+'/exports/'+result.id+'/mp4');assert.equal(mp4.status,200);
    await writeFile(output,Buffer.from(await mp4.arrayBuffer()));
    console.log('Native V2 sample',JSON.stringify(result.result));
  }else{
    await until(()=>manifest);
    assert.equal(manifest.scenes[0].layered.length,1);
    assert.equal(Object.keys(manifest.scenes[0].layered[0].assets).length,3);
    assert.equal(manifest.scenes[0].layered[0].doc.tracks.length,3);
    assert.equal(manifest.scenes[0].sound.dialogue.length,2);
    assert.ok(manifest.scenes[0].sound.dialogueActivity[imported]);
    assert.ok(manifest.scenes[0].sound.dialogue.every(c=>c.asset.mime==='audio/wav'));
    assert.deepEqual(manifest.scenes[0].sound.tracks.find(t=>t.slot==='voice').captions,cues);
  }
  const update=await req(path+'/visual-composition',{op:'save',shot,version:a.data.version,doc:{layers:layers.map((l,i)=>i?l:{...l,x:.51})}});
  assert.equal(update.status,200);
  assert.equal((await req(animation+'?shot='+shot)).data.stale,true);
  assert.equal((await state()).gates[id].visuals,false);
  assert.equal((await req(base+'/export',options)).status,409);
});
