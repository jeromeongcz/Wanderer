import { useEffect, useState } from 'react';
const accents=[['Violet','#9560f5'],['Ocean blue','#3b88e8'],['Emerald','#28ad83'],['Crimson','#e5586c'],['Amber gold','#d89a39'],['Rose','#ea72ac'],['Cyan','#2eafc5'],['Monochrome','#888b9c']] as const;
const providers=['Not configured','Codex','Claude Code','OpenRouter Free'] as const;
export type Appearance={theme:'dark'|'light'|'system';accent:string;compact:boolean;sidebar:boolean;reduced:boolean};
export type Provider={provider:typeof providers[number];model:string;reasoning:string};
export const defaults:Appearance={theme:'dark',accent:'#9560f5',compact:false,sidebar:false,reduced:false};
const defaultProvider:Provider={provider:'Not configured',model:'',reasoning:''};
const HEX=/^#[0-9a-f]{6}$/i;
function fromStorage<T>(key:string,fallback:T):T {
  try {const v=JSON.parse(localStorage.getItem(key)||'null'); return v&&typeof v==='object' ? {...fallback,...v}:fallback;}
  catch {return fallback;}
}
function store(key:string,data:unknown) {try {localStorage.setItem(key,JSON.stringify(data));}catch { /* storage unavailable */ }}
export function useSettings() {
  const [look,setLook]=useState(()=>{
    const a=fromStorage('wanderer.appearance',defaults);
    return {...defaults,theme:['dark','light','system'].includes(a.theme)?a.theme:'dark',accent:HEX.test(a.accent)?a.accent:defaults.accent,
      compact:a.compact===true,sidebar:a.sidebar===true,reduced:a.reduced===true} as Appearance;
  });
  const [ai,setAi]=useState(()=>{
    const a=fromStorage('wanderer.ai',defaultProvider);
    return providers.includes(a.provider)?{provider:a.provider, model:typeof a.model==='string'?a.model.slice(0,80):'',reasoning:typeof a.reasoning==='string'?a.reasoning.slice(0,50):''}:defaultProvider;
  });
  useEffect(()=>{
    const system=matchMedia('(prefers-color-scheme: dark)');
    const apply=()=>{
      document.documentElement.dataset.theme=look.theme==='system'?(system.matches?'dark':'light'):look.theme;
      document.documentElement.dataset.density=look.compact?'compact':'comfortable';
      document.documentElement.dataset.motion=look.reduced?'reduced':'system';
      document.documentElement.style.setProperty('--accent',look.accent);
    };
    apply();system.addEventListener('change',apply);store('wanderer.appearance',look);
    return()=>system.removeEventListener('change',apply);
  },[look]);
  useEffect(()=>store('wanderer.ai',ai),[ai]);
  return {look,setLook,ai,setAi};
}

export function Settings({look,change,ai,changeAI,section}:{look:Appearance;change:(a:Appearance)=>void;ai:Provider;changeAI:(a:Provider)=>void;section:'appearance'|'ai'}) {
  const [hex,setHex]=useState(look.accent);
  useEffect(()=>setHex(look.accent),[look.accent]);
  return section==='appearance'?<section className="panel settings">
    <h2>Appearance</h2><p>Change the studio, not the look of your video.</p>
    <div className="setting-row"><strong>Theme</strong><div className="segments">{(['dark','light','system'] as const).map(theme=>
      <button key={theme} aria-pressed={look.theme===theme} onClick={()=>change({...look,theme})}>{theme}</button>)}</div></div>
    <div className="setting-row"><strong>Accent color</strong><div className="swatches">{accents.map(([name,color])=>
      <button key={name} type="button" aria-label={name} title={name} aria-pressed={look.accent===color}
        style={{background:color}} onClick={()=>change({...look,accent:color})}/>)}</div></div>
    <form className="setting-row" onSubmit={e=>{e.preventDefault();if(HEX.test(hex))change({...look,accent:hex});}}>
      <label htmlFor="custom-hex">Custom accent</label><div className="inline">
        <input aria-label="Color picker" type="color" value={look.accent} onChange={e=>change({...look,accent:e.target.value})}/>
        <input id="custom-hex" value={hex} onChange={e=>setHex(e.target.value)} maxLength={7} pattern="#[0-9a-fA-F]{6}" required/>
        <button>Apply</button></div>
    </form>
    {([['compact','Compact layout'],['sidebar','Collapse sidebar'],['reduced','Reduce motion']] as const).map(([key,label])=>
      <label className="setting-row" key={key}>{label}<input type="checkbox" checked={look[key]} onChange={e=>change({...look,[key]:e.target.checked})}/></label>)}
    <button onClick={()=>change(defaults)}>Restore appearance defaults</button>
  </section>:<section className="panel settings">
    <h2>AI providers</h2><p>Configure display defaults. Connections, model capabilities and per-process overrides are not available in this phase. No AI requests are sent.</p>
    <label className="setting-row">Default provider<select value={ai.provider}
      onChange={e=>changeAI({provider:e.target.value as Provider['provider'],model:'',reasoning:''})}>{providers.map(x=><option key={x}>{x}</option>)}</select></label>
    <label className="setting-row">Model label<input value={ai.model} maxLength={80} disabled={ai.provider==='Not configured'} placeholder="Not set" onChange={e=>changeAI({...ai,model:e.target.value})}/></label>
    <label className="setting-row">Reasoning label<input value={ai.reasoning} maxLength={50} disabled={ai.provider==='Not configured'} placeholder="Not set" onChange={e=>changeAI({...ai,reasoning:e.target.value})}/></label>
  </section>;
}
