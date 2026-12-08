import {sceneTiming} from './speech-timing.ts';

/** Estimated speech for one scene: narration and dialogue together, from the shared speech timing analysis. */
export function sceneSpeechSeconds(scene:{narration:string;dialogue:{line:string}[]}):number{
  return sceneTiming({seconds:0,narration:scene.narration,dialogue:scene.dialogue}).speech;
}

export type SpeechWarning={index:number;title:string;seconds:number;speech:number;excess:number};

/** Scenes whose estimated speech is longer than their allocated duration. Warnings only: nothing here changes the script. */
export function speechWarnings(scenes:{title:string;seconds:number;narration:string;dialogue:{line:string}[]}[]):SpeechWarning[]{
  return scenes.flatMap((scene,index)=>{
    const t=sceneTiming(scene);
    return t.deficit>0?[{index,title:scene.title,seconds:scene.seconds,speech:t.speech,excess:t.deficit}]:[];
  });
}
