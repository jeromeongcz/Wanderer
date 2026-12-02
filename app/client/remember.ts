import { useEffect, useState } from 'react';

const key=(name:string)=>'wanderer.view.'+name;
function recall(name:string):unknown{try{return JSON.parse(localStorage.getItem(key(name))??'null');}catch{return null;}}

/** State for where the user is (a tab, a selected scene) that survives a page refresh. Anything unrecognised falls back to the default. */
export function useRemembered<T>(name:string,initial:T,valid:(value:unknown)=>boolean){
  const [state,setState]=useState<T>(()=>{const saved=recall(name);return saved!==null&&valid(saved)?saved as T:initial;});
  useEffect(()=>{try{localStorage.setItem(key(name),JSON.stringify(state));}catch{ /* storage unavailable: the view just is not remembered */ }},[name,state]);
  return [state,setState] as const;
}
export const oneOf=(...values:string[])=>(value:unknown)=>typeof value==='string'&&values.includes(value);
export const index=(value:unknown)=>Number.isInteger(value)&&(value as number)>=0;
