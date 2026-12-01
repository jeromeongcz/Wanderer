import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {start} from '../app/server/index.mjs';
import {blankBible} from '../app/shared/series.ts';
import {continuity} from '../app/server/series.mjs';

test('canon comparison normalizes duplicate key casing and spacing without inventing contradictions',()=>{
  const references=[{key:'River rule',value:'Never cross at night.'}];
  assert.deepEqual(continuity(references,[{key:'river  rule',value:'Never   cross at NIGHT.'}]),[]);
  assert.equal(continuity(references,[{key:'RIVER RULE',value:'Always cross at night.'}])[0].current,'Never cross at night.');
});
test('series links approved records and supplies only earlier canon to one deliberate creative run',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'wanderer-series-'));
  const model={id:'fixture-model',label:'Fixture model',reasoning:['default']};
  const prompts=[];
  const adapter={catalog:async()=>[model],generate:async(_route,prompt)=>{
    prompts.push(prompt);
    return {result:{title:'Mara returns',logline:'A visitor returns.',storyArc:'Mara learns why the lantern was lost.',
      characters:[],environments:[{name:'Forest',description:'The old forest.'}],scenes:[{
        title:'The path',seconds:30,beat:'Mara returns',narration:'The trees lead her home.',dialogue:[],characters:[],environment:'Forest',
        shot:'Medium',art:'Lantern light',motion:'Slow drift',transition:'Cut',audio:'Forest wind',sourceIds:[],
      }]},actualModel:model.id,usage:{input:250,output:210,reasoning:null}};
  }};
  const server=await start({dir,port:0,creativeAdapters:{Codex:adapter}});
  t.after(async()=>{await server.close();await rm(dir,{recursive:true,force:true});});
  const url=`http://127.0.0.1:${server.port}/api`;
  const post=async(path,b)=>{
    const r=await fetch(url+path,{method:'POST',headers:{'content-type':'application/json','x-wanderer':'1'},body:JSON.stringify(b)});
    return {code:r.status,body:await r.json()};
  };
  const state=()=>fetch(url+'/state').then(r=>r.json());
  const {body:show}=await post('/series',{title:'The Watchers'});
  const bible={...blankBible,world:'Stone mirrors hide the moon.',facts:[{key:'Lantern color',value:'Amber'}],
    characters:[{name:'Mara',appearance:'Green scarf',voice:'Low and gentle',powers:'Light seed',limits:'No fire',relationships:''}]};
  assert.equal((await post('/series/'+show.id+'/save',{title:'The Watchers',bible:{...bible,assetIds:['unknown']},version:0})).code,400);
  assert.equal((await post('/series/'+show.id+'/save',{title:'The Watchers',bible,version:0})).code,200);
  assert.equal((await post('/series/'+show.id+'/save',{title:'Stale',bible,version:0})).code,409);
  const make=async(title,number,kind='Original series')=>{
    const p=(await post('/projects',{title,format:'16:9',kind})).body;
    const e=await post('/series/'+show.id+'/episodes',{projectId:p.id,season:1,number});
    return {p,e};
  };
  const past=await make('One lantern',1),future=await make('The future',3),current=await make('Mara returns',2);
  assert.equal((await make('Wrong type',4,'Folklore')).e.code,400);
  assert.equal((await make('Duplicate slot',2)).e.code,409);
  const pastBody={version:0,title:'One lantern',outline:'Mara first finds the river.',proposed:[{key:'River keeper',value:'Mara'}]};
  assert.equal((await post('/episodes/'+past.e.body.id+'/approve',pastBody)).code,400);
  assert.equal((await post('/episodes/'+past.e.body.id+'/approve',{...pastBody,confirmCanon:true})).code,200);
  const spoiler={version:0,title:'The future',outline:'SECRET FUTURE REVEAL',proposed:[{key:'Future sigil',value:'SECRET FUTURE FACT'}],confirmCanon:true};
  assert.equal((await post('/episodes/'+future.e.body.id+'/approve',spoiler)).code,200);
  const check={version:0,proposed:[{key:'lantern color',value:'Violet'}],title:'Mara returns',outline:'A new day.',confirmCanon:true};
  assert.equal((await post('/episodes/'+current.e.body.id+'/check',check)).body.conflicts[0].current,'Amber');
  assert.equal((await post('/episodes/'+current.e.body.id+'/approve',check)).code,409);
  const route={provider:'Codex',model:model.id,reasoning:'default'};
  assert.equal((await post('/ai/routes',{default:route,overrides:{}})).code,200);
  const r=await post('/projects/'+current.p.id+'/creative/generate',{version:0});
  assert.equal(r.code,202);
  for(let i=0;i<100;i++){
    if((await state()).jobs.find(j=>j.id===r.body.id)?.state==='completed')break;
    await new Promise(r=>setTimeout(r,10));
  }
  assert.equal(prompts.length,1);
  assert.match(prompts[0],/The Watchers/);
  assert.match(prompts[0],/Green scarf/);
  assert.match(prompts[0],/Mara first finds the river/);
  assert.doesNotMatch(prompts[0],/SECRET FUTURE/);
  const usage=(await state()).series[0].usage;
  assert.deepEqual(usage,{jobs:1,reported:1,input:250,output:210});
});
