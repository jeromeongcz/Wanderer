import type {StructuredAction} from './actions.ts';

export type ActionStateSpan={state:string;assetIndex:number;startFrame:number;endFrame:number};
export type ActionStateTransition={fromIndex:number;toIndex:number;startFrame:number;frames:number;easing:string};
export type ActionFrameWarning={actionId:string;state:string;assetIndex:number;fps:number;detail:string};
export type ScheduledActionOccurrence={
  actionId:string;startFrame:number;endFrame:number;cycle?:number;states:ActionStateSpan[];
  transitions:ActionStateTransition[];warnings:ActionFrameWarning[];
};

export type ActionOccurrence={actionId:string;type:'interval'|'event';startMs?:number;endMs?:number;atMs?:number;eventKind?:string;cycle?:number};

const unique=(rows:string[])=>[...new Set(rows.filter(Boolean))];
export function actionStateLabels(action:StructuredAction){
  if(action.visualStates?.length)return action.visualStates.map(state=>state.description);
  return unique([action.initialState,...(action.progression??[]).map(x=>x.state),...(action.keyStates??[]),action.finalState]);
}

/** Maps one already-evaluated action occurrence to output presentation frames without extending its boundaries. */
export function scheduleActionOccurrence(action:StructuredAction,occurrence:ActionOccurrence,fps:number):ScheduledActionOccurrence{
  if(!Number.isInteger(fps)||fps<=0)throw new Error('Invalid output frame rate.');
  if(occurrence.type!=='interval'||!Number.isInteger(occurrence.startMs)||!Number.isInteger(occurrence.endMs))throw new Error('An interval action occurrence is required.');
  const startMs=occurrence.startMs!,endMs=occurrence.endMs!,epsilon=1e-9;
  const startFrame=Math.max(0,Math.ceil(startMs*fps/1000-epsilon)),endFrame=Math.max(0,Math.ceil(endMs*fps/1000-epsilon));
  const count=Math.max(0,endFrame-startFrame),labels=actionStateLabels(action),warnings:ActionFrameWarning[]=[];
  const out:ScheduledActionOccurrence={actionId:action.id,startFrame,endFrame,...(occurrence.cycle===undefined?{}:{cycle:occurrence.cycle}),states:[],transitions:[],warnings};
  if(!labels.length)return out;
  if(count===0){
    for(let i=0;i<labels.length;i++)warnings.push({actionId:action.id,state:labels[i]!,assetIndex:i,fps,detail:'The authored action interval contains no output presentation frame at '+fps+' fps.'});
    return out;
  }
  if(action.visualStates?.length){
    const duration=action.timing.type==='interval'?Math.max(.001,action.timing.end-action.timing.start):1;
    const cadence=action.speed>0?action.speed:1;
    const scheduled=action.visualStates.map((state,index)=>({
      state:state.description,assetIndex:index,
      frame:Math.min(endFrame-1,startFrame+Math.round(Math.min(1,state.at/duration)*count/cadence)),
    }));
    for(let index=0;index<scheduled.length;index++){
      const current=scheduled[index]!,next=scheduled[index+1];
      const stop=next?.frame??endFrame;
      if(stop<=current.frame)warnings.push({actionId:action.id,state:current.state,assetIndex:index,fps,detail:'This authored state has no output presentation frame at '+fps+' fps.'});
      else out.states.push({state:current.state,assetIndex:index,startFrame:current.frame,endFrame:stop});
      if(next&&stop>current.frame){
        const frames=Math.min(stop-current.frame,Math.max(0,Math.round(action.transition.duration*fps)));
        if(frames>0)out.transitions.push({fromIndex:index,toIndex:index+1,startFrame:stop,frames,easing:action.transition.easing});
      }
    }
    return out;
  }
  const finalHold=Math.min(count,Math.max(1,Math.min(Math.round(.25*fps),Math.ceil(count*.25))));
  const active=count-finalHold,finalStart=startFrame+active;
  const authoredDuration=action.timing.type==='interval'?Math.max(1,Math.round((action.timing.end-action.timing.start)*1000)):1;
  const progression=new Map<string,number>();
  for(const p of [...(action.progression??[])].sort((a,b)=>a.at-b.at))if(!progression.has(p.state))progression.set(p.state,Math.max(0,Math.min(authoredDuration,Math.round(p.at*1000))));
  const lastTimed=Math.max(0,...progression.values());
  const keys=unique(action.keyStates??[]).filter(state=>!progression.has(state)&&state!==action.initialState&&state!==action.finalState);
  const keyTimes=new Map(keys.map((state,index)=>[state,lastTimed+(authoredDuration-lastTimed)*(index+1)/(keys.length+1)]));
  const scheduled=labels.map((state,index)=>{
    let authoredAt=state===action.initialState?0:state===action.finalState?authoredDuration:progression.get(state)??keyTimes.get(state)??authoredDuration*(index+1)/(labels.length+1);
    const fraction=Math.max(0,Math.min(1,authoredAt/authoredDuration));
    const cadence=action.speed>0?action.speed:1;
    const offset=Math.min(active,Math.round(fraction*active/cadence));
    return {state,assetIndex:index,frame:startFrame+offset};
  }).sort((a,b)=>a.frame-b.frame||a.assetIndex-b.assetIndex);
  const finalIndex=labels.indexOf(action.finalState),intermediate=scheduled.filter(x=>x.assetIndex!==finalIndex);
  for(let i=0;i<intermediate.length;i++){
    const state=intermediate[i]!,next=intermediate[i+1];
    const stop=Math.min(finalStart,next?.frame??finalStart);
    if(stop<=state.frame)warnings.push({actionId:action.id,state:state.state,assetIndex:state.assetIndex,fps,detail:'This authored state has no output presentation frame at '+fps+' fps.'});
    else out.states.push({state:state.state,assetIndex:state.assetIndex,startFrame:state.frame,endFrame:stop});
  }
  if(finalIndex>=0){
    const prior=intermediate.filter(x=>x.frame<finalStart).at(-1);
    out.states.push({state:action.finalState,assetIndex:finalIndex,startFrame:finalStart,endFrame});
    const transitionFrames=Math.min(finalStart-(prior?.frame??finalStart),Math.max(0,Math.round(action.transition.duration*fps)));
    if(prior&&transitionFrames>0)out.transitions.push({fromIndex:prior.assetIndex,toIndex:finalIndex,startFrame:finalStart,frames:transitionFrames,easing:action.transition.easing});
  }
  for(let i=1;i<scheduled.length;i++){
    const before=scheduled[i-1]!,after=scheduled[i]!;
    if(after.frame<=before.frame)continue;
    const transitionFrames=Math.min(after.frame-before.frame,Math.max(0,Math.round(action.transition.duration*fps)));
    if(transitionFrames>0)out.transitions.push({fromIndex:before.assetIndex,toIndex:after.assetIndex,startFrame:after.frame,frames:transitionFrames,easing:action.transition.easing});
  }
  out.states.sort((a,b)=>a.startFrame-b.startFrame||a.assetIndex-b.assetIndex);
  out.transitions.sort((a,b)=>a.startFrame-b.startFrame);
  return out;
}

export function actionStateAtFrame(occurrence:ScheduledActionOccurrence,frame:number){
  return occurrence.states.find(x=>frame>=x.startFrame&&frame<x.endFrame)??null;
}

export function easingAmount(name:string,position:number){
  const p=Math.max(0,Math.min(1,position));
  if(name==='ease-in')return p*p;
  if(name==='ease-out')return 1-(1-p)*(1-p);
  if(name==='ease-in-out')return p<.5?2*p*p:1-((-2*p+2)**2)/2;
  return p;
}
