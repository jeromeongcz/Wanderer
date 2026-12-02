import { useState } from 'react';
import { briefDefaults, briefGroups, briefPreset } from '../shared/creative-v2.ts';
import type { BriefDetails } from '../shared/creative-v2.ts';

const presetKey='wanderer.creative-brief-presets';
type Presets={name:string;details:BriefDetails}[];
function load():Presets{
  try{const v=JSON.parse(localStorage.getItem(presetKey)??'[]');return Array.isArray(v)?v.filter(p=>typeof p?.name==='string'&&p.details?.fields).slice(0,20):[];}
  catch{return [];}
}
const numeric=new Set(['Asset generation budget','Maximum unique assets','Local generation time preference','Preferred scene duration','Character count preference']);
export function EnhancedBrief({value,factual,disabled,onChange}:{value:BriefDetails|undefined;factual:boolean;disabled:boolean;onChange:(v:BriefDetails)=>void}){
  const details=value??briefDefaults(factual);
  const [presets,setPresets]=useState(load);
  const [name,setName]=useState('');
  const [notice,setNotice]=useState('');
  return <details className="soft-details">
    <summary>Advanced production brief</summary>
    <fieldset disabled={disabled} className="form">
      <legend>Production preferences</legend>
      <label>Research mode<select value={details.research} onChange={e=>onChange({...details,research:e.target.value as BriefDetails['research']})}>
        <option value="automatic">AI source suggestions (confirm each request)</option><option value="manual">Manual sources</option><option value="disabled">Disabled</option>
      </select></label>
      {factual&&<small>Factual plans always require reviewed source evidence before approval.</small>}
      <div className="inline">
        <button type="button" onClick={()=>onChange(briefPreset('story'))}>Short story preset</button>
        <button type="button" onClick={()=>onChange(briefPreset('series'))}>Series preset</button>
        <button type="button" onClick={()=>onChange(briefPreset('factual'))}>Factual preset</button>
      </div>
      <div className="inline">
        <label>Custom preset name<input value={name} maxLength={50} onChange={e=>setName(e.target.value)}/></label>
        <button type="button" disabled={!name.trim()} onClick={()=>{
          const next=[{name:name.trim(),details},...presets.filter(p=>p.name!==name.trim())].slice(0,20);
          try{localStorage.setItem(presetKey,JSON.stringify(next));setPresets(next);setNotice('Preset saved on this device.');}
          catch{setNotice('This browser could not save the preset.');}
        }}>Save advanced preferences as preset</button>
      </div>
      {notice&&<small role="status">{notice}</small>}
      {!!presets.length&&<label>Load a device preset<select value="" onChange={e=>{const preset=presets[Number(e.target.value)];if(preset)onChange(preset.details);}}>
        <option value="" disabled>Choose a preset</option>{presets.map((p,i)=><option key={p.name} value={i}>{p.name}</option>)}
      </select></label>}
      {Object.entries(briefGroups).map(([name,keys])=><details key={name} className="soft-details"><summary>{name}</summary>
        <div className="direction-grid">{keys.map(k=><label key={k}>{k}{k==='Local generation time preference'?' (minutes)':k==='Preferred scene duration'?' (seconds)':k==='Asset generation budget'?' (new images)':''}
          {k==='Production plan format'?<select value={details.fields[k]??''} onChange={e=>onChange({...details,fields:{...details.fields,[k]:e.target.value}})}><option value="">Standard shot plan</option><option value="Sequences">Shot sequences (V3 preview)</option></select>:<input type="text" inputMode={numeric.has(k)?'numeric':undefined} maxLength={numeric.has(k)?5:800}
            value={details.fields[k]??''} onChange={e=>onChange({...details,fields:{...details.fields,[k]:e.target.value}})}/>}
        </label>)}</div>
      </details>)}
    </fieldset>
  </details>;
}
