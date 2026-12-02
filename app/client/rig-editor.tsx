import {useState} from 'react';
import type {AnimationSpec} from '../shared/animation-v2.ts';
import type {Composition} from '../shared/visual-production.ts';
import {targetAt} from '../shared/rig-ik.ts';
import type {LimbRig} from '../shared/rig-ik.ts';

export function RigEditor({doc,art,time,apply}:{doc:AnimationSpec;art:Composition;time:number;apply:(doc:AnimationSpec)=>void}){
  const setup=doc.character??{attachments:[],poses:[]},limbs=setup.limbs??[];
  const [tipId,setTip]=useState(''),[selected,setSelected]=useState(''),[error,setError]=useState('');
  const byId=new Map(art.layers.map(l=>[l.id,l])),parents=new Map(setup.attachments.map(l=>[l.child,l.parent]));
  const valid=art.layers.filter(t=>{
    const l=byId.get(parents.get(t.id)??''),u=l&&byId.get(parents.get(l.id)??'');
    return [u,l,t].every(j=>j?.visible&&j.kind==='Character'&&j.identityId===t.identityId);
  });
  const limb=limbs.find(l=>l.tip===selected);
  const keyTime=Math.round(time*1000)/1000;
  const target=limb&&targetAt(limb.keys,keyTime);
  const save=(next:LimbRig[])=>apply({...doc,character:{...setup,limbs:next}});
  const patch=(next:LimbRig)=>save(limbs.map(l=>l.tip===next.tip?next:l));
  const place=(x:number,y:number)=>{
    if(!limb||!Number.isFinite(x)||!Number.isFinite(y)||x< -1||x>2||y< -1||y>2)return;
    const keys=limb.keys.filter(k=>Math.abs(k.time-keyTime)>=.001);
    if(keys.length>=64){setError('This limb has reached its 64 target key limit.');return;}
    setError('');patch({...limb,keys:[...keys,{time:keyTime,x,y}].sort((a,b)=>a.time-b.time)});
  };
  function add(){
    const tip=valid.find(l=>l.id===tipId),lower=tip&&byId.get(parents.get(tip.id)??''),upper=lower&&byId.get(parents.get(lower.id)??'');
    if(!tip||!lower||!upper)return;
    const chain=[upper,lower,tip],existing=new Set(limbs.flatMap(l=>[l.upper,l.lower,l.tip]));
    const upstream=(id:string,match:Set<string>)=>{
      const seen=new Set<string>();
      for(let p=parents.get(id);p&&!seen.has(p);p=parents.get(p)){if(match.has(p))return true;seen.add(p);}
      return false;
    };
    if(chain.some(l=>existing.has(l.id)||doc.tracks.some(t=>t.target===l.id&&(t.hidden||t.clips.length)))||
      upstream(upper.id,existing)||limbs.some(l=>upstream(l.upper,new Set(chain.map(j=>j.id))))){
      setError('Use an independent chain with no existing motion on its three joints.');return;
    }
    if(Math.hypot(upper.x-lower.x,upper.y-lower.y)<.001||Math.hypot(lower.x-tip.x,lower.y-tip.y)<.001){
      setError('Place the three joint pivots at separate positions in Scene Builder.');return;
    }
    save([...limbs,{upper:upper.id,lower:lower.id,tip:tip.id,bend:1,keys:[{time:0,x:tip.x,y:tip.y}]}]);setSelected(tip.id);setTip('');setError('');
  }
  return <details className="soft-details"><summary>Two-joint rig</summary><div className="form">
    <p className="muted">Attach three separate Character layers: upper limb → lower limb → hand or foot. Set pivots at those joints in Scene Builder. The target positions the tip and bends both joints without stretching them. Scrub to another frame to key a new target.</p>
    <label>Chain tip<select aria-label="Chain tip" value={tipId} onChange={e=>setTip(e.target.value)}><option value="">Choose an attached hand or foot</option>
      {valid.filter(l=>!limbs.some(r=>r.tip===l.id)).map(l=><option key={l.id} value={l.id}>{l.title}</option>)}</select></label>
    <button disabled={!tipId||limbs.length>=6} onClick={add}>Add two-joint rig</button>
    {!!limbs.length&&<label>Active limb<select value={selected} onChange={e=>{setSelected(e.target.value);setError('');}}><option value="">Choose a configured limb</option>
      {limbs.map(l=><option key={l.tip} value={l.tip}>{byId.get(l.tip)?.title??'Missing layer'}</option>)}</select></label>}
    {limb&&target&&<>
      <label>Joint bend<select value={limb.bend} onChange={e=>patch({...limb,bend:e.target.value==='1'?1:-1})}><option value="1">Side A</option><option value="-1">Side B</option></select></label>
      <label>Target X <output>{Math.round(target.x*100)}%</output><input type="range" aria-label="IK target X" min="-100" max="200" value={Math.round(target.x*100)} onChange={e=>place(Number(e.target.value)/100,target.y)}/></label>
      <label>Target Y <output>{Math.round(target.y*100)}%</output><input type="range" aria-label="IK target Y" min="-100" max="200" value={Math.round(target.y*100)} onChange={e=>place(target.x,Number(e.target.value)/100)}/></label>
      <p className="muted">{limb.keys.length} target keys · {keyTime.toFixed(3)}s · coordinates relative to the canvas before camera motion</p>
      <button disabled={limb.keys.length<=1||!limb.keys.some(k=>Math.abs(k.time-keyTime)<.001)} onClick={()=>patch({...limb,keys:limb.keys.filter(k=>Math.abs(k.time-keyTime)>=.001)})}>Remove target key at playhead</button>
      <button onClick={()=>{save(limbs.filter(l=>l.tip!==limb.tip));setSelected('');}}>Remove rig from draft</button>
    </>}
    {error&&<p role="alert">{error}</p>}
  </div></details>;
}
