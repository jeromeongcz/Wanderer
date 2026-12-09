/** Leading-edge throttle: the first call runs at once, so an isolated change is as fresh as before. Calls inside the following `ms` window collapse into one trailing run, so a burst or steady stream cannot flood the client. */
export function coalesce(run:()=>void,ms:number){
 let timer:ReturnType<typeof setTimeout>|undefined,pending=false;
 const flush=()=>{timer=undefined;if(pending){pending=false;call();}};
 function call(){if(timer===undefined){run();timer=setTimeout(flush,ms);}else pending=true;}
 return {call,cancel(){clearTimeout(timer);timer=undefined;pending=false;}};
}
