import { BookOpen, ChevronDown, Clapperboard, Layers, Lightbulb, Move, Palette, PenLine, Save, SearchCheck, SlidersHorizontal, Volume2 } from 'lucide-react';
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
const groupIcons:Record<string,typeof Palette>={Story:Lightbulb,Script:PenLine,Visual:Palette,Animation:Move,Audio:Volume2,Production:Clapperboard};
export function EnhancedBrief({value,factual,disabled,onChange}:{value:BriefDetails|undefined;factual:boolean;disabled:boolean;onChange:(v:BriefDetails)=>void}){
  const details=value??briefDefaults(factual);
  const [presets,setPresets]=useState(load);
  const [name,setName]=useState('');
  const [notice,setNotice]=useState('');
  const filled=(keys:readonly string[])=>keys.filter(k=>k!=='Production plan format'&&details.fields[k]?.trim()).length;
  const total=Object.values(briefGroups).reduce((n,keys)=>n+filled(keys),0);
  const presetCards=[['story','Short story','Setup, escalation, resolution',BookOpen],['series','Series','Episodes that carry on',Layers],['factual','Factual','Questions and evidence',SearchCheck]] as const;
  return <details className="brief-adv">
    <summary><span className="brief-adv-icon" aria-hidden="true"><SlidersHorizontal size={20}/></span>
      <span className="brief-adv-title"><strong>Advanced production brief</strong><small>Optional preferences for story, script, look, motion, sound and production</small></span>
      <span className={'brief-adv-count'+(total?' some':'')}>{total?`${total} set`:'Nothing set'}</span><ChevronDown size={18} className="brief-adv-chevron" aria-hidden="true"/></summary>
    <fieldset disabled={disabled} className="form brief-adv-body" aria-label="Production preferences">
      <h4 className="brief-adv-label">Start from a preset <small>(replaces the preferences below)</small></h4>
      <div className="preset-cards">{presetCards.map(([id,name,hint,Icon])=><button type="button" key={id} className="preset-card" aria-label={name+' preset'} onClick={()=>onChange(briefPreset(id))}>
        <span className="asset-group-icon"><Icon size={16}/></span><span><strong>{name} preset</strong><small>{hint}</small></span></button>)}</div>
      <h4 className="brief-adv-label">Preferences</h4>
      <div className="brief-groups">{Object.entries(briefGroups).map(([group,keys])=>{const Icon=groupIcons[group]??SlidersHorizontal,n=filled(keys),count=keys.filter(k=>k!=='Production plan format').length;
        return <details key={group} className={'brief-group'+(n?' some':'')}><summary><span className="asset-group-icon"><Icon size={16}/></span><span className="brief-adv-title"><strong>{group}</strong><small>{n?`${n} of ${count} set`:`${count} options`}</small></span><ChevronDown size={16} className="brief-adv-chevron" aria-hidden="true"/></summary>
          <div className="direction-grid">{keys.filter(k=>k!=='Production plan format').map(k=><label key={k}>{k}{k==='Local generation time preference'?' (minutes)':k==='Preferred scene duration'?' (seconds)':k==='Asset generation budget'?' (new images)':''}
            <input type="text" inputMode={numeric.has(k)?'numeric':undefined} maxLength={numeric.has(k)?5:800}
              value={details.fields[k]??''} placeholder="Not set" onChange={e=>onChange({...details,fields:{...details.fields,[k]:e.target.value}})}/>
          </label>)}</div>
        </details>;})}</div>
      <h4 className="brief-adv-label">Your presets <small>(saved on this device)</small></h4>
      <div className="preset-save">
        <input aria-label="Custom preset name" value={name} maxLength={50} placeholder="Name this set of preferences" onChange={e=>setName(e.target.value)}/>
        <button type="button" disabled={!name.trim()} onClick={()=>{
          const next=[{name:name.trim(),details},...presets.filter(p=>p.name!==name.trim())].slice(0,20);
          try{localStorage.setItem(presetKey,JSON.stringify(next));setPresets(next);setNotice('Preset saved on this device.');}
          catch{setNotice('This browser could not save the preset.');}
        }}><Save size={15}/> Save advanced preferences as preset</button>
        {!!presets.length&&<select aria-label="Load a device preset" value="" onChange={e=>{const preset=presets[Number(e.target.value)];if(preset)onChange(preset.details);}}>
          <option value="" disabled>Load a saved preset</option>{presets.map((p,i)=><option key={p.name} value={i}>{p.name}</option>)}
        </select>}
      </div>
      {notice&&<small role="status">{notice}</small>}
    </fieldset>
  </details>;
}
