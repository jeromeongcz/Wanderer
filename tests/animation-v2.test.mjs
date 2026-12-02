import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {start} from '../app/server/index.mjs';
import {configDefault} from '../app/shared/creative.ts';
import {newIdentity,newScene} from '../app/shared/creative-v2.ts';
import {draftLayer} from '../app/shared/visual-production.ts';
import {defaultTimeline,defaultClip,defaultKey,neutral,composePose,inspectAnimation,easing,transformsAt} from '../app/shared/animation-v2.ts';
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
  const config=(await req(base+'/creative/config',{version:0,config:{...configDefault,duration:3}})).data;
  const production=newScene(3),shot=production.shots[0].id;
  const data={schemaVersion:2,title:'Moonlit ridge',logline:'Mist and foliage at dusk.',storyArc:'Night settles over the ridge.',characters:[],
    environments:[{name:'Ridge',description:'A moonlit alpine valley',identity:newIdentity()}],scenes:[{
      title:'Moonlit ridge',seconds:3,beat:'Night settles',narration:'The valley is still.',characters:[],dialogue:[],environment:'Ridge',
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
  await pixels('Moonlit Ridge',158);
  const layers=[{...draftLayer(background,'Moonlit valley','Background'),scale:1.09,depth:-.6},
    {...draftLayer(field,'Left foreground','Foreground'),width:.56,height:1.08,x:.21,y:.65,scale:1.35,depth:.45},
    {...draftLayer(field,'Right foreground','Foreground'),width:.48,height:1,x:.85,y:.57,scale:1.42,depth:.8}];
  const a=await req(path+'/visual-composition',{op:'save',version:0,shot,doc:{layers}});
  assert.equal(a.status,200,JSON.stringify(a.data));
  const animation=path+'/animation-v2';
  const doc={...defaultTimeline(3),tracks:[track(layers[1].id,3,{x:.14,rotation:7}),track(layers[2].id,3,{x:-.12,y:.11,rotation:-5}),track('camera',3,{scale:1.12})],
    effects:[{id:'warm-dust',effect:'Embers',start:0,end:3,seed:31,intensity:.57,speed:.7,angle:36,opacity:.65,color:'#efbb76',plane:'front'}]};
  const m=await req(animation,{op:'save',shot,version:0,visualVersion:a.data.version,doc});
  assert.equal(m.status,200,JSON.stringify(m.data));
  const approve=()=>req(animation,{op:'approve',shot,version:1,visualVersion:a.data.version,confirm:true});
  assert.equal((await approve()).status,409);
  const yes=await req(path+'/visual-composition',{op:'approve',shot,version:a.data.version,confirm:true});assert.equal(yes.status,200,JSON.stringify(yes.data));
  assert.equal((await approve()).status,200);
  assert.equal((await state()).gates[id].visuals,true);
  const options={resolution:'720p',fps:24,quality:'draft',captions:'off',transition:'Cut',sceneId:s.id};
  const run=await req(base+'/export',options);assert.equal(run.status,202,JSON.stringify(run.data));
  if(output){
    const result=await until(async()=>{const e=(await state()).exports.find(x=>x.id===run.data.id);if(['failed','cancelled','interrupted'].includes(e?.state))assert.fail(e.detail);return e?.state==='completed'&&e;},130_000);
    assert.equal(result.result.frames,72);
    assert.equal(result.result.seconds,3);
    const mp4=await fetch(root+'/exports/'+result.id+'/mp4');assert.equal(mp4.status,200);
    await writeFile(output,Buffer.from(await mp4.arrayBuffer()));
    console.log('Native V2 sample',JSON.stringify(result.result));
  }else{
    await until(()=>manifest);
    assert.equal(manifest.scenes[0].layered.length,1);
    assert.equal(Object.keys(manifest.scenes[0].layered[0].assets).length,2);
    assert.equal(manifest.scenes[0].layered[0].doc.tracks.length,3);
  }
  const update=await req(path+'/visual-composition',{op:'save',shot,version:a.data.version,doc:{layers:layers.map((l,i)=>i?l:{...l,x:.51})}});
  assert.equal(update.status,200);
  assert.equal((await req(animation+'?shot='+shot)).data.stale,true);
  assert.equal((await state()).gates[id].visuals,false);
  assert.equal((await req(base+'/export',options)).status,409);
});
