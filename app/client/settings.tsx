import { useEffect, useState } from 'react';
const accents=[['Violet','#9560f5'],['Ocean blue','#3b88e8'],['Emerald','#28ad83'],['Crimson','#e5586c'],['Amber gold','#d89a39'],['Rose','#ea72ac'],['Cyan','#2eafc5'],['Monochrome','#888b9c']] as const;
export type Appearance={theme:'dark'|'light'|'system';accent:string;compact:boolean;sidebar:boolean;reduced:boolean};
export const defaults:Appearance={theme:'dark',accent:'#9560f5',compact:false,sidebar:false,reduced:false};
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
  return {look,setLook};
}

export function Settings({look,change}:{look:Appearance;change:(a:Appearance)=>void}) {
  const [hex,setHex]=useState(look.accent);
  useEffect(()=>setHex(look.accent),[look.accent]);
  return <section className="panel settings">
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
  </section>;
}
