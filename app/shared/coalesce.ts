/** Runs `run` once, `ms` after the last call. A burst of server change events therefore becomes one reload. */
export function coalesce(run:()=>void,ms:number){
 let timer:ReturnType<typeof setTimeout>|undefined;
 return {call(){clearTimeout(timer);timer=setTimeout(()=>{timer=undefined;run();},ms);},cancel(){clearTimeout(timer);timer=undefined;}};
}
