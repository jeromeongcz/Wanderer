import assert from 'node:assert/strict';
import test from 'node:test';
import {chromium} from 'playwright-core';
import {copyFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {app,job,until} from './helpers/imagegen-fixtures.mjs';
import {forestPlan} from '../benchmarks/sequence-v3/plan.mjs';
import {encodePng} from '../app/server/imagegen/matte.mjs';
import {configDefault} from '../app/server/creative/schema.mjs';
import {probe} from '../app/server/export/native.mjs';

const poses=[
  {id:'plant',at:0,description:'Plant front boot and brace rear knee',prompt:'',anchor:{x:.45,y:.73,contactX:116/180,contactY:260/320}},
  {id:'transfer',at:1,description:'Transfer weight and pass the rear leg',prompt:'',anchor:{x:.59,y:.81,contactX:111/180,contactY:264/320}},
  {id:'contact',at:2,description:'Lead boot lands on the lower tread',prompt:'',anchor:{x:.73,y:.89,contactX:115/180,contactY:252/320}},
];
function plate(index){
  const width=180,height=320,rgba=Buffer.alloc(width*height*4);
  const color=(x,y,r,g,b,a=255)=>{const i=(y*width+x)*4;rgba[i]=r;rgba[i+1]=g;rgba[i+2]=b;rgba[i+3]=a;};
  if(index<0){
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const screenX=.5+1.15*(x/width-.5);
      const tread=screenX<.53?.73:screenX<.67?.81:.89;
      const step=(.5+(tread+.012-.5)/1.15)*height;
      const edge=Math.abs(y-step)<3,shade=Math.floor(38+18*Math.sin((x+y)/86)+(y>=step?14:0));
      color(x,y,edge?shade+25:shade,edge?shade+29:shade+8,edge?shade+33:shade+22);
    }
  }else{
    const ellipse=(cx,cy,rx,ry,r,g,b)=>{for(let y=Math.max(0,cy-ry);y<Math.min(height,cy+ry+1);y++)for(let x=Math.max(0,cx-rx);x<Math.min(width,cx+rx+1);x++)
      if(((x-cx)/rx)**2+((y-cy)/ry)**2<=1)color(x,y,r,g,b);};
    const limb=(x,y,xx,yy,r,g,b)=>{for(let i=0;i<=60;i++)ellipse(Math.round(x+(xx-x)*i/60),Math.round(y+(yy-y)*i/60),6,7,r,g,b);};
    const legs=[[[70,246],[113,260]],[[90,252],[108,264]],[[74,264],[112,252]]][index];
    const knee=[[76,227],[77,220],[101,225]][index];
    limb(90,201,knee[0],knee[1],35,62,103);
    limb(knee[0],knee[1],legs[0][0],legs[0][1],35,62,103);
    limb(93,201,104,229,52,94,146);
    limb(104,229,legs[1][0],legs[1][1],52,94,146);
    ellipse(legs[0][0]+3,legs[0][1],9,5,212,143,64);
    ellipse(legs[1][0]+3,legs[1][1],9,5,212,143,64);
    ellipse(90,175,19,31,52,94,146);
    limb(103,156,120,178+index*3,67,110,162);
    ellipse(91,141,15,17,36,77,121);
    ellipse(96,144,9,11,192,148,93);
    // High-saturation contact marker for browser/export pixel comparison.
    ellipse(legs[1][0]+3,legs[1][1],4,3,255,46,6);
  }
  return encodePng({width,height,rgba});
}
test('action-only stair poses survive real UI scrubbing and native HyperFrames export',async t=>{
  const f=await app(t),p=forestPlan({withActions:true}),scene=p.scenes[0],q=scene.production.shots[0];
  const s=q.sequences.find(s=>s.kind==='character'),a=s.actions[0],b=q.sequences.find(s=>s.kind==='background');
  scene.title='Stair continuity fixture';scene.seconds=3;scene.narration='';scene.production.shots=[q];
  q.title='Stair contact fixture';q.seconds=3;q.camera='Static';q.fields={Framing:'Full figure',Background:'Stairs'};
  q.sequences=[{...b,end:3,action:''},{...s,action:'Stair descent',end:3,loop:false,actionCycle:null,poses:poses.map(x=>x.description),
    actions:[{...a,timing:{type:'interval',start:0,end:3},motionType:'stair-descent',description:'Alternating steps with weight transfer',speed:1,transition:{duration:0,easing:'linear'},visualStates:poses}]}];
  q.motionIntents=[{id:'descent',subjectId:'traveler',type:'stair-descent',visible:'Step down with changing leg poses',evidence:'Full figure on stairs',start:0,end:3,importance:'required',actionIds:[a.id]}];
  const created=await f.post('/projects',{title:'Stair contact fixture',kind:'Folklore',format:'9:16',premise:'A fictional traveler descends three steps.'}),id=created.body.id;
  const base='/projects/'+id;
  const post=async(path,body,status=200)=>{const r=await f.post(base+path,body);assert.equal(r.status,status,JSON.stringify(r.body));return r.body;};
  const cfg=await post('/creative/config',{version:0,config:{...configDefault,duration:3,quality:'Draft',details:{research:'disabled',fields:{'Production plan format':'Sequences'}}}});
  const saved=await post('/creative/draft',{version:cfg.version,draft:p});
  await post('/creative/approve',{version:saved.version,continue:true});
  const scope=(await f.get(base+'/sequences')).body;
  assert.equal(scope.assets.length,4);
  for(const r of scope.assets){
    const res=await fetch(f.url()+'/api'+base+'/sequences/import/'+r.fingerprint,{method:'POST',headers:{'Content-Type':'image/png','X-Wanderer':'1','X-File-Name':'prepared.png'},body:plate(r.actionFrame??-1)});
    assert.equal(res.status,201,await res.clone().text());
  }
  async function run(path,data){
    const next=await post(path,data,202);
    await until(async()=>{const j=await job(f,next.id);if(j&&['failed','interrupted','cancelled'].includes(j.state))assert.fail(JSON.stringify(j));return j?.state==='completed';},'Native action output',90000);
    return next.id;
  }
  await run('/sequences/prepare',{});
  await post('/sequences/approve-frames',{});
  const preview=await post('/sequences/preview',{shotId:q.id,fps:30});
  const frames=preview.shots[0].layers.find(l=>l.kind==='character').actionSchedule.states;
  assert.deepEqual(frames.map(x=>x.frame.anchor),poses.map(x=>x.anchor));
  const chrome=await chromium.launch({executablePath:process.env.WANDERER_BROWSER,args:['--no-sandbox']});
  t.after(()=>chrome.close());
  const page=await chrome.newPage({viewport:{width:1280,height:1000}});
  await page.goto(f.url()+'/#project='+id);
  const ws=page.getByRole('region',{name:'Automatic sequence production'});
  await ws.getByRole('button',{name:'Animation',exact:true}).click();
  await ws.getByRole('button',{name:'Generate motion preview'}).click();
  const seek=ws.getByLabel('Preview position');
  await seek.waitFor();
  const moments=[0,.5,1,1.5,2,2.5];
  const measured=[];
  for(const [i,time] of moments.entries()){
    await seek.fill(String(time));
    const expected=poses[Math.floor(i/2)].anchor;
    const get=()=>page.evaluate(()=>{
      const c=document.querySelector('canvas.sequence-preview');if(!c)return null;
      const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      let n=0,x=0,y=0;
      for(let p=0;p<d.length;p+=4)if(d[p]>220&&d[p+1]<80&&d[p+2]<45){n++;x+=(p/4)%c.width;y+=Math.floor(p/4/c.width);}
      return n?{x:x/n/c.width,y:y/n/c.height}:null;
    });
    let m;
    try{await until(async()=>{m=await get();return m&&Math.abs(m.x-expected.x)<.02&&Math.abs(m.y-expected.y)<.02;},'Pose scrub',3000);}catch(e){console.log({time,expected,actual:m,input:await seek.inputValue()});throw e;}
    measured.push(m);
  }
  assert.ok(measured[2].x>measured[0].x+.1&&measured[4].x>measured[2].x+.1);
  assert.ok(measured[2].y>measured[0].y+.05&&measured[4].y>measured[2].y+.05);
  await post('/sequences/approve-shots',{expectedVersions:preview.reviewVersions,fps:30});
  await post('/compose/approve',{version:0,fps:30});
  const rendered=await run('/export',{sceneId:null,resolution:'720p',fps:30,quality:'draft',captions:'off',transition:'Cut'});
  const file=join(f.dir,'exports',rendered+'.mp4'),info=await probe(file);
  assert.equal(+info.format.duration,3);const v=info.streams.find(s=>s.codec_type==='video');assert.equal(+v.nb_frames,90);
  for(const [i,time] of moments.entries()){
    const r=spawnSync('ffmpeg',['-v','error','-ss',String(time),'-i',file,'-vf','scale=360:640','-frames:v','1','-f','rawvideo','-pix_fmt','rgb24','-'],{maxBuffer:1024*1024});
    assert.equal(r.status,0,String(r.stderr));assert.equal(r.stdout.length,360*640*3);
    let n=0,x=0,y=0;
    for(let p=0;p<r.stdout.length;p+=3)if(r.stdout[p]>210&&r.stdout[p+1]<86&&r.stdout[p+2]<55){n++;x+=(p/3)%360;y+=Math.floor(p/3/360);}
    assert.ok(n>3,'an action-only pose must appear in the export');
    assert.ok(Math.abs(x/n/360-measured[i].x)<.02&&Math.abs(y/n/640-measured[i].y)<.02,'preview and export place the same pose at '+time+'s');
  }
  if(process.env.WANDERER_STAIR_TEST_MP4){await copyFile(file,process.env.WANDERER_STAIR_TEST_MP4);assert.ok((await readFile(process.env.WANDERER_STAIR_TEST_MP4)).length);}
});
