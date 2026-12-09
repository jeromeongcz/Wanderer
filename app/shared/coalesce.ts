/** Runs `run` at most once per `ms` window. The first call in a quiet moment schedules the run; later calls inside the window join it. A steady stream of events therefore still gets a reload every `ms`, instead of being starved by a debounce that restarts on each event. */
export function coalesce(run:()=>void,ms:number){
 let timer:ReturnType<typeof setTimeout>|undefined;
 return {call(){if(timer!==undefined)return;timer=setTimeout(()=>{timer=undefined;run();},ms);},cancel(){clearTimeout(timer);timer=undefined;}};
}
